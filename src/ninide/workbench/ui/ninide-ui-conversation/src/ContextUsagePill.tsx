import { useCallback, useEffect, useRef, useState } from "react";
import { piSessionInfo, piSessionUsage, agentOnPluginEvent } from "@/lib/agent/pi-client";
import type { ContextInfo, SessionUsage } from "@ninide/shared-types";

 






interface Snapshot {
  ctx: ContextInfo;
  usage?: SessionUsage;
}

 
function fmtToken(t: number, useMillions: boolean): string {
  if (useMillions) {
    const millions = t / 1_000_000;
    return `${Number.isInteger(millions) ? millions : millions.toFixed(1)}M`;
  }
  if (t >= 1000) return `${(t / 1000).toFixed(1)}K`;
  return String(t);
}

interface CategoryRow {
  key: string;
  label: string;
  tokens: number;
  detail?: string;
}

function buildRows(ctx: ContextInfo): CategoryRow[] {
  const cats = ctx.usageCategories ?? [];
  const skills = cats.find((c) => c.label === "Skills");
  const mcp = cats.find((c) => c.label === "MCP servers");
  const rows: CategoryRow[] = [
    { key: "messages", label: "Messages", tokens: ctx.messageTokens },
    { key: "tools", label: "System tools", tokens: ctx.toolDefinitionsTokens },
    { key: "skills", label: "Skills", tokens: skills?.tokens ?? 0, detail: skills?.detail },
    { key: "system", label: "System prompt", tokens: ctx.systemPromptTokens },
  ];
  if (mcp && mcp.tokens > 0) {
    rows.push({ key: "mcp", label: "MCP", tokens: mcp.tokens, detail: mcp.detail });
  }
   
   
   
  const known = rows.reduce((s, r) => s + r.tokens, 0);
  if (known > ctx.used && known > 0) {
    const scale = ctx.used / known;
    for (const r of rows) r.tokens = Math.round(r.tokens * scale);
    rows.push({ key: "other", label: "Other", tokens: Math.max(0, ctx.used - rows.reduce((s, r) => s + r.tokens, 0)) });
  } else {
    rows.push({ key: "other", label: "Other", tokens: Math.max(0, ctx.used - known) });
  }
  return rows;
}

export function ContextUsagePill({ sessionId, onRefreshSignal }: { sessionId: string; onRefreshSignal?: number }) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    try {
      const info = await piSessionInfo(sessionId);
      if (info?.context?.total) {
        let usage: SessionUsage | undefined;
        try {
          const fetchedUsage = await piSessionUsage(sessionId);
          if (fetchedUsage) usage = fetchedUsage;
        } catch {   }
        setSnap({ ctx: info.context, usage });
      }
    } catch {   }
  }, [sessionId]);

   
  useEffect(() => {
    setSnap(null);
    setOpen(false);
    void refresh();
  }, [sessionId, refresh]);

   
   
   
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void agentOnPluginEvent((event) => {
      if (disposed) return;
      if (event.type === "pi/context" || event.type === "pi/context-status" || event.type === "pi/context-compacted" || event.type === "pi/context-compaction-requested") {
        void refresh();
      }
    }).then((stop) => {
      if (disposed) stop();
      else unlisten = stop;
    }).catch(() => {   });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [refresh]);
   
  useEffect(() => {
    if (onRefreshSignal !== undefined) void refresh();
  }, [onRefreshSignal, refresh]);

   
  useEffect(() => {
    if (!open) return;
    void refresh();
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, refresh]);

  const ctx = snap?.ctx;
  if (!ctx || !ctx.total) return null;

  const pct = ctx.usagePct;
  const useMillions = ctx.total >= 1_000_000;
  const rows = buildRows(ctx);
  const cacheHit =
    snap.usage && snap.usage.inputTokens > 0
      ? `${((snap.usage.cachedReadTokens / snap.usage.inputTokens) * 100).toFixed(1)}%`
      : "—";

   
  const r = 7;
  const c = 2 * Math.PI * r;
  const offset = c - (Math.min(pct, 100) / 100) * c;

  return (
    <div className="context-usage" ref={ref}>
      <button
        type="button"
        className={"context-usage__pill" + (open ? " context-usage__pill--open" : "")}
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}
        title={`${pct}% · ${fmtToken(ctx.used, useMillions)} / ${fmtToken(ctx.total, useMillions)} context used`}
      >
        <svg width="18" height="18" viewBox="0 0 18 18" className="context-usage__ring">
          <circle cx="9" cy="9" r={r} fill="none" className="context-usage__ring-track" />
          <circle
            cx="9" cy="9" r={r} fill="none"
            className="context-usage__ring-progress"
            strokeDasharray={c}
            strokeDashoffset={offset}
          />
        </svg>
        <span className="context-usage__pill-text">
          {pct}%
        </span>
      </button>
      {open && (
        <div className="context-usage__popover">
          <div className="context-usage__popover-header">
            <span className="context-usage__popover-title">Context capacity</span>
            <span className="context-usage__popover-summary">
              {fmtToken(ctx.used, useMillions)}/{fmtToken(ctx.total, useMillions)} ({pct}%)
            </span>
          </div>
          <div className="context-usage__bar">
            <div
              className="context-usage__bar-fill"
              style={{ width: `${Math.min(100, Math.max(0, (ctx.used / ctx.total) * 100))}%` }}
            />
          </div>
          <ul className="context-usage__rows">
            {rows.map((r) => (
              <li key={r.key} className="context-usage__row">
                <span className={`context-usage__swatch context-usage__swatch--${r.key}`} />
                <span className="context-usage__row-label">
                  {r.label}
                  {r.detail ? <span className="context-usage__row-detail">{r.detail}</span> : null}
                </span>
                <span className="context-usage__row-value">
                  {ctx.used > 0 ? `${((r.tokens / ctx.used) * 100).toFixed(1)}%` : "0%"}
                </span>
              </li>
            ))}
          </ul>
          <div className="context-usage__footer">
            <span>Average cache hit rate</span>
            <span className="context-usage__footer-value">{cacheHit}</span>
          </div>
        </div>
      )}
    </div>
  );
}
