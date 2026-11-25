 






import { useEffect, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { invoke } from "@/lib/platform/electron-api";
import { useLocale } from "@ninide/ui-locale/client";

export interface TerminalPanelProps {
   
  cwd?: string;
   
  theme?: { background: string; foreground: string };
}

 



function cssToken(host: HTMLElement, name: string): string | undefined {
  const value = getComputedStyle(host).getPropertyValue(name).trim();
  return value || undefined;
}

export function TerminalPanel({ cwd, theme }: TerminalPanelProps) {
   
  const locale = useLocale();
  const hostRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<{ id: string } | null>(null);
  const termRef = useRef<Terminal | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const term = new Terminal({
      convertEol: false,
      cursorBlink: true,
      fontSize: 13,
      fontFamily: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, monospace',
       
      theme: {
        background: theme?.background ?? cssToken(host, "--wb-bg-primary"),
        foreground: theme?.foreground ?? cssToken(host, "--wb-text-strong"),
      },
      scrollback: 5000,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    try {
      fit.fit();
    } catch {
       
    }

    let sessionId: string | null = null;
    let disposed = false;
    const offHandlers: Array<() => void> = [];
    const resizeSubscription = term.onResize(({ cols, rows }) => {
      if (!sessionId) return;
      void invoke("terminal:resize", { id: sessionId, cols, rows }).catch((error) => {
        if (!disposed) term.write(`\r\n\x1b[31m${String(error)}\x1b[0m\r\n`);
      });
    });
    const resizeObserver = new ResizeObserver(() => {
      try {
        fit.fit();
      } catch {
         
      }
    });
    resizeObserver.observe(host);

    const api = (window as unknown as {
      api?: {
        invoke: (channel: string, payload?: unknown) => Promise<unknown>;
        events?: { on: (channel: string, cb: (payload: unknown) => void) => () => void };
      };
    }).api;

    term.onData((data) => {
      if (!sessionId) return;
      void api?.invoke("terminal:input", { id: sessionId, data }).catch(() => undefined);
    });

    void (async () => {
      try {
        const created = (await invoke("terminal:create", {
          cwd,
          cols: term.cols,
          rows: term.rows,
        })) as { id: string };
        if (disposed) {
          void invoke("terminal:kill", { id: created.id }).catch(() => undefined);
          return;
        }
        sessionId = created.id;
        sessionRef.current = { id: created.id };
        host.dataset.sessionId = created.id;
        await invoke("terminal:resize", { id: created.id, cols: term.cols, rows: term.rows });

        const onOutput = (payload: unknown) => {
          const data = (payload as { id?: string; data?: string }) ?? {};
          if (data.id !== created.id) return;
          term.write(data.data ?? "");
        };
        const onExit = (payload: unknown) => {
          const data = (payload as { id?: string; code?: number }) ?? {};
          if (data.id !== created.id) return;
          term.write(`\r\n\x1b[2m[${locale.t("chat.terminal.exit", { code: data.code ?? "?" })}]\x1b[0m\r\n`);
        };
         
        offHandlers.push(
          api?.events?.on("terminal:output", onOutput) ?? (() => undefined),
          api?.events?.on("terminal:exit", onExit) ?? (() => undefined),
        );
      } catch (error) {
        term.write(`\r\n\x1b[31m${locale.t("chat.terminal.createFailed", { error: String(error).replace(/^Error:\s*/, "") })}\x1b[0m\r\n`);
      }
    })();

    return () => {
      disposed = true;
      resizeObserver.disconnect();
      resizeSubscription.dispose();
      offHandlers.forEach((fn) => fn?.());
      if (sessionRef.current) {
        void invoke("terminal:kill", { id: sessionRef.current.id }).catch(() => undefined);
      }
      term.dispose();
      termRef.current = null;
    };
   
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cwd, theme, JSON.stringify(theme)]);

  return (
    <div className="terminal-panel" data-testid="terminal-panel">
      <div ref={hostRef} className="terminal-panel__host" />
    </div>
  );
}
