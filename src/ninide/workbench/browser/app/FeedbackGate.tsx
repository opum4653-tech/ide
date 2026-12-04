/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { lazy, useCallback, useMemo, useState, type ComponentType } from "react";
import { localize } from "@ninide/nls";

import { auditRecord } from "@/lib/audit/auditClient";
import { APP_VERSION } from "@ninide/platform/app-version";

import { useSlotComponent } from "./slotBridge";

const FeedbackPopup = lazy(() =>
  import("@ninide/ui-onboarding").then((m) => ({ default: m.FeedbackPopup })),
);

export interface FeedbackGateProps {
  open: boolean;
  onClose(): void;
   
  onToast?(message: string): void;
}

interface FeedbackPayload {
  sentiment: "up" | "down";
  comment: string;
}

export function FeedbackGate({ open, onClose, onToast }: FeedbackGateProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = useCallback(
    async (payload: FeedbackPayload) => {
      setBusy(true);
      setError(null);
      try {
        const result = await auditRecord({
          event: "user-feedback",
          outcome: "info",
          subject: payload.sentiment === "up" ? "thumbs-up" : "thumbs-down",
          detail: {
            comment: payload.comment,
            appVersion: APP_VERSION,
          },
        });
        if (result && result.ok === false) {
          setError(result.error || localize("feedback.auditWriteFailed", "Failed to write local audit log"));
          return;
        }
        onToast?.(localize("feedback.savedLocally", "Feedback recorded in local audit log (stored locally only)"));
        onClose();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        setBusy(false);
      }
    },
    [onClose, onToast],
  );

  const Fallback = useMemo(
    () => FeedbackPopup as unknown as ComponentType<Record<string, unknown>>,
    [],
  );
  const Popup = useSlotComponent<ComponentType<Record<string, unknown>>>(
    "onboarding.feedback",
    Fallback,
  );

  if (!open) return null;

  return (
    <div className="feedback-gate" data-testid="feedback-gate">
      <Popup
        onSubmit={submit}
        onDismiss={onClose}
        busy={busy}
        error={error ?? undefined}
      />
    </div>
  );
}
