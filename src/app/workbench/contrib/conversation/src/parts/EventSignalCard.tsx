/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useEffect, useState } from "react";
import { BookOpen, ChevronDown, ChevronRight, Lightbulb, Webhook, X } from "lucide-react";
import { useLiveStatusStore, type LiveSessionSignal } from "@app/ui-state/live-status-store";
import { useSessionSignalStore, type SessionSignalNotice } from "../controller/sessionSignalStore";

const EMPTY_SIGNALS: LiveSessionSignal[] = [];

function NoticeIcon({ kind }: { kind: SessionSignalNotice["kind"] }) {
  if (kind === "hook") return <Webhook size={13} strokeWidth={1.85} aria-hidden="true" />;
  if (kind === "skill") return <BookOpen size={13} strokeWidth={1.85} aria-hidden="true" />;
  return <Lightbulb size={13} strokeWidth={1.85} aria-hidden="true" />;
}

function EventSignalCardInner({ sessionId }: { sessionId: string | null }) {
  const notices = useSessionSignalStore((s) => (sessionId ? s.notices[sessionId] ?? [] : []));
  const pushNotice = useSessionSignalStore((s) => s.pushNotice);
  const clearNotices = useSessionSignalStore((s) => s.clearNotices);
  const setSecretPrompt = useSessionSignalStore((s) => s.setSecretPrompt);
  const queuedSignals = useLiveStatusStore((s) => (sessionId ? s.signalsBySession[sessionId] ?? EMPTY_SIGNALS : EMPTY_SIGNALS));
  const clearSignals = useLiveStatusStore((s) => s.clearSignals);
  const [expanded, setExpanded] = useState(false);

  // Drain any live signals queued in the root store (even while ChatView was unmounted).
  useEffect(() => {
    if (!sessionId || queuedSignals.length === 0) return;
    for (const d of queuedSignals) {
      if (d.signalType === "secret_request" && d.secretPrompt) {
        setSecretPrompt(sessionId, {
          sessionId,
          ...d.secretPrompt,
        });
      } else if (d.signalType === "hook" || d.signalType === "skill" || d.signalType === "nudge") {
        pushNotice(sessionId, {
          kind: d.signalType,
          title: d.title || d.signalType,
          ...(d.detail ? { detail: d.detail } : {}),
          ...(typeof d.allowed === "boolean" ? { allowed: d.allowed } : {}),
        });
      }
    }
    clearSignals(sessionId);
  }, [clearSignals, pushNotice, queuedSignals, sessionId, setSecretPrompt]);

  if (!sessionId || notices.length === 0) return null;

  const latest = notices[notices.length - 1]!;

  return (
    <div className={`event-signal-card event-signal-card--${latest.kind}`} data-testid="event-signal-card">
      <div className="event-signal-card__head">
        <button
          type="button"
          className="event-signal-card__toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? <ChevronDown size={13} strokeWidth={1.75} /> : <ChevronRight size={13} strokeWidth={1.75} />}
          <NoticeIcon kind={latest.kind} />
          <span className="event-signal-card__title">{latest.title}</span>
          {notices.length > 1 && (
            <span className="event-signal-card__count">+{notices.length - 1} more</span>
          )}
        </button>
        <button
          type="button"
          className="event-signal-card__close"
          onClick={() => clearNotices(sessionId)}
          aria-label="Clear runtime notices"
          title="Clear"
        >
          <X size={12} strokeWidth={1.85} />
        </button>
      </div>
      {expanded && (
        <ul className="event-signal-card__list">
          {notices.map((item) => (
            <li key={item.id} className="event-signal-card__item">
              <NoticeIcon kind={item.kind} />
              <span className="event-signal-card__item-title">{item.title}</span>
              {item.detail && <span className="event-signal-card__item-detail">{item.detail}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export const EventSignalCard = memo(EventSignalCardInner);
