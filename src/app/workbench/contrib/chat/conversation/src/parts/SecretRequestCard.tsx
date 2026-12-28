/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useState } from "react";
import { KeyRound, Lock, X } from "lucide-react";
import { Button } from "@app/primitives";
import { submitSessionSecret } from "@app/contract/ninsorAgentClient";
import { useSessionSignalStore } from "../controller/sessionSignalStore";

export interface SecretRequestCardProps {
  sessionId: string | null;
  onToast?: (msg: string) => void;
}

function SecretRequestCardInner({ sessionId, onToast }: SecretRequestCardProps) {
  const prompt = useSessionSignalStore((s) => (sessionId ? s.secretPrompts[sessionId] : undefined));
  const setSecretPrompt = useSessionSignalStore((s) => s.setSecretPrompt);
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);

  if (!sessionId || !prompt) return null;

  const handleSave = async () => {
    const trimmed = value.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    try {
      await submitSessionSecret(prompt.key, trimmed);
      setValue("");
      setSecretPrompt(sessionId, undefined);
      onToast?.(`Secret "${prompt.key}" encrypted in local vault`);
    } catch (err) {
      onToast?.(`Failed to store secret: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      className="secret-request-card"
      aria-label="Secret required"
      data-testid="secret-request-card"
    >
      <div className="secret-request-card__head">
        <div className="secret-request-card__title">
          <KeyRound size={14} strokeWidth={1.85} aria-hidden="true" />
          <span>{prompt.label || prompt.key}</span>
          <span className="secret-request-card__badge">
            <Lock size={10} strokeWidth={2} aria-hidden="true" />
            <span>Encrypted Vault</span>
          </span>
        </div>
        <button
          type="button"
          className="secret-request-card__close"
          onClick={() => setSecretPrompt(sessionId, undefined)}
          aria-label="Dismiss secret prompt"
          title="Dismiss"
        >
          <X size={13} strokeWidth={1.85} />
        </button>
      </div>
      {prompt.description && (
        <p className="secret-request-card__desc">{prompt.description}</p>
      )}
      <div className="secret-request-card__row">
        <input
          type="password"
          className="secret-request-card__input"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && value.trim() && !saving) {
              e.preventDefault();
              void handleSave();
            }
          }}
          placeholder={`Enter ${prompt.key} (never logged in chat)`}
          aria-label={`Secret value for ${prompt.key}`}
          autoComplete="off"
        />
        <Button
          variant="primary"
          size="sm"
          type="button"
          disabled={!value.trim() || saving}
          onClick={() => void handleSave()}
          data-testid="secret-request-save"
        >
          {saving ? "Saving…" : "Save to Vault"}
        </Button>
      </div>
    </section>
  );
}

export const SecretRequestCard = memo(SecretRequestCardInner);
