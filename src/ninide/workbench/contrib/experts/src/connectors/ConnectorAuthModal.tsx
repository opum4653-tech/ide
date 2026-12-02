/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef } from "react";
import type { ConnectorItem } from "@ninide/shared-types";
import { ConnectorIcon } from "../shared/components/ConnectorIcon";
import { englishIdentifier, englishText } from "../shared/controller/englishText";

interface Props {
  connector: ConnectorItem;
  root?: string;
   
  error?: string;
  onClose: () => void;
}

export function ConnectorAuthModal({ connector, root, error, onClose }: Props) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const name = englishText(connector.nameEn || connector.name, englishIdentifier(connector.id, "Connector"));

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  return (
    <div className="ec-modal-overlay" ref={overlayRef} role="presentation"
      onClick={(e) => { if (e.target === overlayRef.current) onClose(); }}>
      <div className="ec-modal">
        <button type="button" className="ec-modal-close" onClick={onClose} aria-label="Close">×</button>

        <div className="ec-modal-header">
          <ConnectorIcon local={connector.iconLocal} name={name} size={48} shape="square" root={root} />
          <div className="ec-modal-info">
            <div className="ec-modal-title">{name} authorization</div>
            <p className="ec-modal-desc">
              {error ? "Authorization incomplete" : "An authorization page opened in your browser. Complete sign-in there…"}
            </p>
          </div>
        </div>

        {error ? (
          <div className="cn-auth-error">
            <p>{error}</p>
            <p className="cn-auth-error-hint">
              This service may not support standard OAuth. Add credentials in MCP settings under Configure MCP.
            </p>
          </div>
        ) : (
          <div className="cn-auth-waiting">
            <span className="cn-spinner" aria-hidden />
            <span>Waiting for browser authorization…</span>
          </div>
        )}

        <button type="button" className="um-btn um-btn--grey cn-auth-cancel" onClick={onClose}>
          {error ? "Close" : "Cancel"}
        </button>
      </div>
    </div>
  );
}
