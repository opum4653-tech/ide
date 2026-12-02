/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import type { ConnectorItem } from "@ninide/shared-types";
import { connectorsReadMcpConfig } from "@ninide/ui-contract/pi-client";
import { ConnectorIcon } from "../shared/components/ConnectorIcon";
import { ConfigureIcon } from "@ninide/ui-primitives/icons";
import type { ConnectorAuthState } from "./ConnectorsTab";
import { englishIdentifier, englishText } from "../shared/controller/englishText";

interface Props {
  connector: ConnectorItem;
   
  root: string;
   
  authState?: ConnectorAuthState;
  onClose: () => void;
   
  onConfigure: () => void;
   
  onUnauth?: () => void;
  onToast?: (m: string) => void;
}

const STATE_LABEL: Record<ConnectorAuthState, string | null> = {
  none: null,
  installed: "Connected",
  authed: "Authorized",
  "needs-auth": "Authorization needed",
};

export function ConnectorDetailModal({
  connector, root, authState = "none", onClose, onConfigure, onUnauth, onToast,
}: Props) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const [mcpConfig, setMcpConfig] = useState<string>("");

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  useEffect(() => {
    let disposed = false;
    setMcpConfig("");
    if (!root || !connector.source) return;
    connectorsReadMcpConfig(root, connector.source)
      .then((txt) => { if (!disposed) setMcpConfig(txt); })
      .catch(() => { if (!disposed) setMcpConfig(""); });
    return () => { disposed = true; };
  }, [root, connector.source]);

  const examples = (connector.examplesZh ?? []).filter((example) => !/[\u3400-\u9fff]/.test(example)).slice(0, 8);
  const name = englishText(connector.nameEn || connector.name, englishIdentifier(connector.id, "Connector"));
  const description = englishText(connector.descEn || connector.desc, "");
  const stateLabel = STATE_LABEL[authState];
  const primaryLabel =
    authState === "needs-auth" ? "Authorize"
    : authState === "installed" || authState === "authed" ? "Reconfigure"
    : connector.authMode || connector.kind === "cli" ? "Connect and authorize"
    : "Configure connection";

  return (
    <div
      className="ec-modal-overlay"
      ref={overlayRef}
      role="presentation"
      onClick={(e) => { if (e.target === overlayRef.current) onClose(); }}
    >
      <div className="ec-modal">
        <button className="ec-modal-close" onClick={onClose} aria-label="Close">×</button>

        <div className="ec-modal-header">
          <ConnectorIcon local={connector.iconLocal} name={name} size={64} shape="square" root={root} />
          <div className="ec-modal-info">
            <div className="ec-modal-title">{name}</div>
            <div className="ec-modal-meta">
              <span>{connector.kind === "unknown" ? "Connector" : connector.kind.toUpperCase()}</span>
              {connector.authMode && <><span className="ec-modal-dot">·</span><span>Authorization required</span></>}
              {stateLabel && (
                <><span className="ec-modal-dot">·</span>
                <span className={`cn-badge ${authState === "needs-auth" ? "cn-badge--warn" : "cn-badge--ok"}`}>
                  {stateLabel}
                </span></>
              )}
            </div>
          </div>
        </div>

        {description && (
          <div className="ec-modal-section">
            <div className="ec-modal-section-title">About</div>
            <p className="ec-modal-desc">{description}</p>
          </div>
        )}

        {examples.length > 0 && (
          <div className="ec-modal-section">
            <div className="ec-modal-section-title">Try asking</div>
            <div className="ec-modal-quick-prompts">
              {examples.map((qp, i) => (
                <button
                  key={i}
                  className="ec-modal-qp-btn"
                  onClick={() => {
                    navigator.clipboard?.writeText(qp).then(
                      () => onToast?.("Copied to clipboard"),
                      () => {   },
                    );
                  }}
                >
                  <span className="ec-modal-qp-text">"{qp}"</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {mcpConfig && (
          <div className="ec-modal-section">
            <div className="ec-modal-section-title">MCP configuration</div>
            <pre className="cn-modal-code"><code>{mcpConfig}</code></pre>
          </div>
        )}

        <div className="cn-modal-actions">
          <button className="ec-modal-summon-btn" onClick={onConfigure}>
            <ConfigureIcon size="sm" /><span style={{ marginLeft: 6 }}>{primaryLabel}</span>
          </button>
          {connector.kind === "cli" && authState === "authed" && onUnauth && (
            <button className="um-btn um-btn--grey" onClick={onUnauth}>Revoke authorization</button>
          )}
        </div>
      </div>
    </div>
  );
}
