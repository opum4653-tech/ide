/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useId, useRef, useState } from "react";
import { RefreshButton, Skeleton, WorkbenchWatermark } from "@app/primitives";
import {
  rewindExecute,
  rewindPoints,
  sessionFork,
} from "@app/contract/ninsorAgentClient";
import type { RewindPoint } from "@app/sharedTypes";
import { ChevronDown, Clock, GitBranch } from "lucide-react";
import { confirm } from "@app/platform/electronApi";

type RewindMode = "conversation" | "files" | "all";

const MODE_LABELS: Record<RewindMode, string> = {
  conversation: "Conversation",
  files: "Files",
  all: "Everything",
};

const MODE_TITLES: Record<RewindMode, string> = {
  conversation: "Rewind conversation history without changing files",
  files: "Rewind file changes without changing the conversation",
  all: "Rewind everything (conversation, files, and memory)",
};

interface RewindBarProps {
  sessionId: string;
  cwd?: string;
  onForked?: (newSessionId: string) => void;
  onRewound?: () => void;
  onToast?: (msg: string) => void;
}

export function RewindBar({
  sessionId,
  cwd,
  onForked,
  onRewound,
  onToast,
}: RewindBarProps) {
  const [open, setOpen] = useState(false);
  const [points, setPoints] = useState<RewindPoint[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
   
  const [selectedMode, setSelectedMode] = useState<RewindMode>("all");
   
  const [focusedIndex, setFocusedIndex] = useState<number>(0);
  const dropdownId = useId();
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const loadPoints = async () => {
    setLoading(true);
    try {
      setPoints(await rewindPoints(sessionId));
    } catch {
      setPoints([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && points.length === 0) loadPoints();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, sessionId]);

  useEffect(() => {
    if (open) setFocusedIndex(0);
  }, [open, points.length]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === "ArrowDown" && points.length > 0) {
        e.preventDefault();
        setFocusedIndex((i) => (i + 1) % points.length);
      } else if (e.key === "ArrowUp" && points.length > 0) {
        e.preventDefault();
        setFocusedIndex((i) => (i <= 0 ? points.length - 1 : i - 1));
      } else if (e.key === "Enter" && points[focusedIndex]) {
        e.preventDefault();
        void handleRewind(points[focusedIndex].promptIndex);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, points, focusedIndex]);

  const handleRewind = async (idx: number) => {
    setBusy(true);
    try {
      await rewindExecute(sessionId, idx, selectedMode, true);
      const label = MODE_LABELS[selectedMode];
      onToast?.(`Rewound (${label})`);
      onRewound?.();
      setOpen(false);
    } catch (e) {
      onToast?.(`Rewind failed: ${String(e).replace(/^Error:\s*/, "")}`);
    } finally {
      setBusy(false);
    }
  };

  const handleFork = async () => {
    if (!await confirm("Fork this conversation?", { tone: "warning", description: "A copy will be created as a new conversation. The original will be kept." })) return;
    setBusy(true);
    try {
      const newId = await sessionFork(sessionId, cwd);
      onToast?.(`Forked to a new conversation ${newId.slice(0, 8)}`);

      setOpen(false);
      onForked?.(newId);
    } catch (e) {
      onToast?.(`Fork failed: ${String(e).replace(/^Error:\s*/, "")}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rewind-bar">
      <button
        ref={triggerRef}
        className="rewind-bar__btn"
        onClick={() => setOpen((v) => !v)}
        disabled={busy}
        title="Rewind to a previous step"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={dropdownId}
      >
        <Clock size={14} aria-hidden="true" /> Rewind
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      <button
        className="rewind-bar__btn"
        onClick={handleFork}
        disabled={busy}
        title="Fork this conversation"
      >
        <GitBranch size={14} aria-hidden="true" /> Fork
      </button>

      {open && (
        <div
          id={dropdownId}
          ref={dropdownRef}
          className="rewind-bar__dropdown rewind-bar__dropdown--timeline"
          role="dialog"
          aria-modal="false"
          aria-label="Rewind timeline"
        >
          {null}
          <div className="rewind-bar__header">
            <span>Rewind timeline</span>
            <RefreshButton
              variant="unstyled"
              className="rewind-bar__refresh"
              iconSize={12}
              onRefresh={loadPoints}
              loading={loading}
              disabled={loading}
              aria-label="Refresh rewind points"
            >
              {" "}{loading ? "Loading…" : "Refresh"}
            </RefreshButton>
          </div>

          {null}
          <div className="rewind-bar__modes" role="radiogroup" aria-label="Rewind mode">
            {(Object.keys(MODE_LABELS) as RewindMode[]).map((mode) => (
              <button
                key={mode}
                className={
                  "rewind-bar__mode-btn" +
                  (selectedMode === mode ? " rewind-bar__mode-btn--active" : "")
                }
                onClick={() => setSelectedMode(mode)}
                title={MODE_TITLES[mode]}
                role="radio"
                aria-checked={selectedMode === mode}
              >
                {MODE_LABELS[mode]}
              </button>
            ))}
          </div>

          {null}
          {loading && (
            <div className="rewind-bar__empty" aria-busy="true">
              <Skeleton width={160} height={13} borderRadius={4} />
            </div>
          )}
          {!loading && points.length === 0 && (
            <div className="rewind-bar__empty">
              <WorkbenchWatermark surface="panel" compact subtitle="No rewind points yet. This conversation is new." />
            </div>
          )}
          <ul className="rewind-bar__timeline" role="listbox" aria-label="Rewind points">
            {points.map((p, idx) => (
              <li
                key={p.promptIndex}
                className={
                  "rewind-bar__timeline-item" +
                  (idx === focusedIndex ? " rewind-bar__timeline-item--focused" : "")
                }
                role="option"
                aria-selected={idx === focusedIndex}
                onMouseEnter={() => setFocusedIndex(idx)}
              >
                {null}
                <div className="rewind-bar__timeline-rail">
                  <span className="rewind-bar__timeline-dot" />
                </div>

                {null}
                <div className="rewind-bar__timeline-card">
                  <div className="rewind-bar__timeline-time">
                    {p.timestamp
                      ? new Date(p.timestamp).toLocaleString()
                      : `#${p.promptIndex}`}
                  </div>
                  {p.promptPreview && (
                    <div className="rewind-bar__timeline-prompt">
                      {p.promptPreview.length > 80
                        ? p.promptPreview.slice(0, 80) + "…"
                        : p.promptPreview}
                    </div>
                  )}
                  {p.messagePreview && (
                    <div className="rewind-bar__timeline-response">
                      {p.messagePreview.length > 60
                        ? p.messagePreview.slice(0, 60) + "…"
                        : p.messagePreview}
                    </div>
                  )}

                  {null}
                  <div className="rewind-bar__timeline-badges">
                    {p.hasFileChanges && (
                      <span className="rewind-bar__badge rewind-bar__badge--file">
                        Files
                      </span>
                    )}
                    {p.hasMemoryChanges && (
                      <span className="rewind-bar__badge rewind-bar__badge--memory">
                        Memory
                      </span>
                    )}
                    {p.toolNames && p.toolNames.length > 0 && (
                      <span className="rewind-bar__badge rewind-bar__badge--tool">
                        Tools: {p.toolNames.slice(0, 3).join(", ")}
                        {p.toolNames.length > 3 && ` +${p.toolNames.length - 3}`}
                      </span>
                    )}
                  </div>

                  {null}
                  <button
                    className="rewind-bar__timeline-action"
                    onClick={() => handleRewind(p.promptIndex)}
                    disabled={busy}
                    aria-label={`Rewind to step ${p.promptIndex + 1} (${MODE_LABELS[selectedMode]})`}
                  >
                    Rewind to this point ({MODE_LABELS[selectedMode]})
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
