/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import { localize } from "@ninide/nls";
import QRCode from "qrcode";
import { Copy as CopyIcon } from "lucide-react";
import type { ConnectorItem } from "@ninide/shared-types";
import { openUrl } from "@ninide/ui-contract/pi-client";
import { OpenExternalIcon } from "@ninide/ui-primitives/icons";
import { ConnectorIcon } from "../shared/components/ConnectorIcon";

interface Props {
  connector: ConnectorItem;
  root?: string;
   
  url?: string;
   
  showQr: boolean;
   
  logs: string[];
  onCancel: () => void;
  onToast?: (m: string) => void;
}

export function ConnectorQrModal({ connector, root, url, showQr, logs, onCancel, onToast }: Props) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const [qrDataUrl, setQrDataUrl] = useState("");

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onCancel]);

  useEffect(() => {
    setQrDataUrl("");
    if (!url || !showQr) return;
    let disposed = false;
    QRCode.toDataURL(url, { margin: 1, width: 220 })
      .then((d) => { if (!disposed) setQrDataUrl(d); })
      .catch(() => {   });
    return () => { disposed = true; };
  }, [url, showQr]);

  const copyUrl = () => {
    if (!url) return;
    navigator.clipboard?.writeText(url).then(
      () => onToast?.(localize("experts.qr.copiedUrl", "Authorization link copied")),
      () => {   },
    );
  };

  return (
    <div className="ec-modal-overlay" ref={overlayRef} role="presentation"
      onClick={(e) => { if (e.target === overlayRef.current) onCancel(); }}>
      <div className="ec-modal">
        <button type="button" className="ec-modal-close" onClick={onCancel} aria-label={localize("common.close", "Close")}>×</button>

        <div className="ec-modal-header">
          <ConnectorIcon local={connector.iconLocal} name={connector.name} size={48} shape="square" root={root} />
          <div className="ec-modal-info">
            <div className="ec-modal-title">{localize("experts.connector.authTitle", "{0} Authorization", connector.name)}</div>
            <p className="ec-modal-desc">
              {url
                ? (showQr ? localize("experts.qr.scanPrompt", "Scan the QR code with your phone to authorize") : localize("experts.qr.openPrompt", "Open the link below to complete authorization"))
                : localize("experts.qr.preparing", "Preparing authorization…")}
            </p>
          </div>
        </div>

        {url && showQr && qrDataUrl && (
          <div className="cn-qr-wrap">
            <img className="cn-qr-img" src={qrDataUrl} alt={localize("experts.qr.imgAlt", "Authorization QR code")} />
          </div>
        )}

        {url && (
          <div className="cn-qr-linkrow">
            <span className="cn-qr-url" title={url}>{url}</span>
            <button type="button" className="ec-source-btn" onClick={copyUrl} title={localize("experts.qr.copyLink", "Copy link")}>
              <CopyIcon size={14} />
            </button>
            <button type="button" className="ec-source-btn" onClick={() => openUrl(url)} title={localize("experts.qr.openInBrowser", "Open in browser")}>
              <OpenExternalIcon size="sm" />
            </button>
          </div>
        )}

        {!url && (
          <div className="cn-auth-waiting">
            <span className="cn-spinner" aria-hidden />
            <span>{logs.length > 0 ? logs[logs.length - 1] : localize("experts.qr.startingCmd", "Starting authorization command…")}</span>
          </div>
        )}

        <button type="button" className="um-btn um-btn--grey cn-auth-cancel" onClick={onCancel}>
          {localize("experts.qr.cancelAuth", "Cancel Authorization")}
        </button>
      </div>
    </div>
  );
}
