/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import { invoke, listenSafe } from "@app/platform/electronApi";
import { DropdownMenu } from "@app/primitives";
import type { BackgroundSessionRecord } from "@app/contract/ninsorAgentClient";
import styles from "../styles/StatusBar.module.css";

function stateLabel(state: BackgroundSessionRecord["state"]): string {
  if (state === "running") return "Running";
  if (state === "waiting-approval") return "Needs approval";
  if (state === "completed") return "Done";
  if (state === "failed") return "Failed";
  return "Stopped";
}

export function BackgroundSessionsMenu() {
  const [sessions, setSessions] = useState<BackgroundSessionRecord[]>([]);
  const [open, setOpen] = useState(false);

  const load = useCallback(() => {
    void invoke<{ sessions?: BackgroundSessionRecord[] }>("sessionBackground:list", {})
      .then((res) => setSessions(Array.isArray(res?.sessions) ? res.sessions : []))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    load();
    let disposed = false;
    let stop: (() => void) | undefined;
    void listenSafe<{ sessions?: BackgroundSessionRecord[] }>("app://background-sessions-changed", (event) => {
      if (event.payload && Array.isArray(event.payload.sessions)) setSessions(event.payload.sessions);
    })
      .then((cleanup) => {
        if (disposed) cleanup?.();
        else stop = cleanup ?? undefined;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      stop?.();
    };
  }, [load]);

  if (sessions.length === 0) return null;

  const activeCount = sessions.filter((s) => s.state === "running" || s.state === "waiting-approval").length;
  const approvalCount = sessions.filter((s) => s.state === "waiting-approval").length;
  const unreadCount = sessions.filter((s) => s.unread).length;
  const label = `Background ${activeCount > 0 ? activeCount : sessions.length}${unreadCount > 0 ? ` (${unreadCount} new)` : ""}`;
  const tone = approvalCount > 0 ? styles.dotWarn : unreadCount > 0 ? styles.dotOk : activeCount > 0 ? styles.dotBusy : styles.dotNeutral;

  const openSession = (session: BackgroundSessionRecord) => {
    setOpen(false);
    void invoke("sessionBackground:read", { sessionId: session.sessionId }).catch(() => undefined);
    window.dispatchEvent(
      new CustomEvent("app:background-open-session", { detail: { sessionId: session.sessionId, cwd: session.cwd } }),
    );
  };

  return (
    <DropdownMenu
      open={open}
      onOpenChange={setOpen}
      onClose={() => setOpen(false)}
      preferredPosition="above"
      align="right"
      ariaLabel="Background sessions"
      trigger={
        <button
          type="button"
          className={styles.item + " " + styles.itemButton}
          title="Background sessions"
          aria-label="Background sessions"
          aria-haspopup="menu"
          aria-expanded={open}
          data-testid="background-sessions-trigger"
        >
          <span className={styles.dot + " " + tone} aria-hidden />
          <span className={styles.label}>{label}</span>
        </button>
      }
    >
      {sessions.map((session) => (
        <button
          key={session.sessionId}
          type="button"
          role="menuitem"
          className="app-dropdown__item"
          title={session.summary ?? session.title}
          onClick={() => openSession(session)}
        >
          <span className="app-dropdown__item-label">
            {session.title} — {stateLabel(session.state)}
            {session.unread ? " (new)" : ""}
          </span>
        </button>
      ))}
    </DropdownMenu>
  );
}
