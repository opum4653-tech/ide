/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ConnectorItem } from "@ninide/shared-types";
import { AddIcon, CheckIcon, RefreshCwIcon } from "@ninide/ui-primitives/icons";
import { ConnectorIcon } from "../shared/components/ConnectorIcon";
import type { ConnectorAuthState } from "./ConnectorsTab";
import { englishIdentifier, englishText } from "../shared/controller/englishText";

const BADGE: Record<ConnectorAuthState, { text: string; cls: string } | null> = {
  none: null,
  installed: { text: "Connected", cls: "cn-badge--ok" },
  authed: { text: "Authorized", cls: "cn-badge--ok" },
  "needs-auth": { text: "Authorization needed", cls: "cn-badge--warn" },
};

export function ConnectorCard({
  connector, authState = "none", onOpen, onConfigure, root,
}: {
  connector: ConnectorItem;
  authState?: ConnectorAuthState;
  onOpen: (c: ConnectorItem) => void;
  onConfigure: (c: ConnectorItem) => void;
  root?: string;
}) {
  const badge = BADGE[authState];
  const connected = authState === "installed" || authState === "authed";
  const name = englishText(connector.nameEn || connector.name, englishIdentifier(connector.id, "Connector"));
  const description = englishText(connector.descEn || connector.desc, "Description is not available in English.");

  const openFromCard = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(connector); }
  };
  return (
    <div className="cn-card" role="button" tabIndex={0}
      onClick={() => onOpen(connector)}
      onKeyDown={openFromCard}>
      <ConnectorIcon local={connector.iconLocal} name={connector.name} size={36} shape="square" root={root} />
      <div className="cn-card-info">
        <div className="cn-card-name">
          {name}
          {badge && <span className={`cn-badge ${badge.cls}`}>{badge.text}</span>}
        </div>
        <p className="cn-card-desc">{description}</p>
      </div>
      <button type="button" className="sk-add"
        title={connected ? "Reconfigure" : authState === "needs-auth" ? "Authorize" : "Configure or connect"}
        onClick={(e) => { e.stopPropagation(); onConfigure(connector); }}>
        {connected ? <CheckIcon size="sm" /> : authState === "needs-auth" ? <RefreshCwIcon size="sm" /> : <AddIcon size="sm" />}
      </button>
    </div>
  );
}
