/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo } from "react";
import { MessageCircleQuestion, X } from "lucide-react";
import { Spinner } from "@app/ui-primitives";
import { useSessionSignalStore } from "../controller/sessionSignalStore";

function BtwSideCardInner({ sessionId }: { sessionId: string | null }) {
  const btw = useSessionSignalStore((s) => (sessionId ? s.btw[sessionId] : undefined));
  const setBtw = useSessionSignalStore((s) => s.setBtw);

  if (!sessionId || !btw) return null;

  return (
    <div className="btw-side-card" role="region" aria-label="Side question answer" data-testid="btw-side-card">
      <div className="btw-side-card__head">
        <div className="btw-side-card__title">
          <MessageCircleQuestion size={14} strokeWidth={1.85} aria-hidden="true" />
          <span className="btw-side-card__tag">/btw</span>
          <span className="btw-side-card__question">{btw.question}</span>
        </div>
        <button
          type="button"
          className="btw-side-card__close"
          onClick={() => setBtw(sessionId, undefined)}
          aria-label="Dismiss side answer"
          title="Dismiss"
          data-testid="btw-side-close"
        >
          <X size={13} strokeWidth={1.85} />
        </button>
      </div>
      <div className="btw-side-card__body">
        {btw.loading ? (
          <div className="btw-side-card__loading">
            <Spinner size={14} />
            <span>Thinking on side channel without interrupting active work…</span>
          </div>
        ) : btw.error ? (
          <div className="btw-side-card__error">{btw.error}</div>
        ) : (
          <div className="btw-side-card__answer">{btw.answer}</div>
        )}
      </div>
    </div>
  );
}

export const BtwSideCard = memo(BtwSideCardInner);
