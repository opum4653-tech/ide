/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import { localize } from "@ninide/nls";
import type { ConnectorItem } from "@ninide/shared-types";
import { OpenExternalIcon } from "@ninide/ui-primitives/icons";
import { ConnectorIcon } from "../shared/components/ConnectorIcon";

interface Props {
  connector: ConnectorItem;
  root?: string;
   
  initialValues?: Record<string, string>;
  onClose: () => void;
  onSubmit: (values: Record<string, string>) => void;
}

export function ConnectorTokenForm({ connector, root, initialValues, onClose, onSubmit }: Props) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const schema = connector.tokenSchema!;
  const [values, setValues] = useState<Record<string, string>>(initialValues ?? {});

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  const requiredFields = schema.fields.filter((f) => f.required);
  const allRequiredFilled = requiredFields.every((f) => (values[f.key] ?? "").trim());

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!allRequiredFilled) return;
    onSubmit(values);
  };

  return (
    <div className="ec-modal-overlay" ref={overlayRef} role="presentation"
      onClick={(e) => { if (e.target === overlayRef.current) onClose(); }}>
      <form className="ec-modal" onSubmit={handleSubmit}>
        <button type="button" className="ec-modal-close" onClick={onClose} aria-label={localize("common.close", "Close")}>×</button>

        <div className="ec-modal-header">
          <ConnectorIcon local={connector.iconLocal} name={connector.name} size={48} shape="square" root={root} />
          <div className="ec-modal-info">
            <div className="ec-modal-title">{schema.title || localize("experts.connector.authTitle", "{0} Authorization", connector.name)}</div>
            {schema.description && <p className="ec-modal-desc">{schema.description}</p>}
          </div>
        </div>

        {schema.docUrl && (
          <a className="cn-token-doclink" href={schema.docUrl} target="_blank" rel="noreferrer">
            <OpenExternalIcon size="sm" /><span>{schema.docLabel || localize("experts.connector.howToGet", "How to obtain?")}</span>
          </a>
        )}

        <div className="cn-token-fields">
          {schema.fields.map((f) => (
            <label key={f.key} className="cn-token-field">
              <span className="cn-token-label">
                {f.label || f.key}
                {f.required && <span className="cn-token-required">*</span>}
              </span>
              <input
                className="cn-token-input"
                type={f.type === "password" ? "password" : "text"}
                placeholder={f.placeholder || ""}
                value={values[f.key] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                autoFocus={f === schema.fields[0]}
              />
              {f.description && <span className="cn-token-help">{f.description}</span>}
            </label>
          ))}
        </div>

        <button type="submit" className="ec-modal-summon-btn" disabled={!allRequiredFilled}>
          {localize("experts.connector.connect", "Connect")}
        </button>
      </form>
    </div>
  );
}
