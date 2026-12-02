/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ComponentType, ReactNode } from "react";
import { useEffect, useState } from "react";
import { MarketPills, type MarketTab } from "./MarketHeader";
import {
  MARKET_TAB_EVENT,
  clearRequestedMarketTab,
  consumeRequestedMarketTab,
  isMarketTab,
  readRequestedMarketTab,
} from "@ninide/agent-rpc/navigation/market-tab";
import { ExpertsTab } from "../experts/ExpertsTab";
import { SkillsTab } from "../skills/SkillsTab";
import { ConnectorsTab } from "../connectors/ConnectorsTab";
import { MarketplacePanel } from "@ninide/ui-mcp";
import { useSlotComponents } from "@ninide/ui-runtime/client";

interface Props {
   
  onGoHome?: () => void;
  onToast?: (message: string) => void;

  sessionId?: string;
   
  initialTab?: MarketTab;
}

export function ExpertsPanel({ onGoHome, onToast, sessionId, initialTab }: Props) {

  const [tab, setTab] = useState<MarketTab>(
    () => consumeRequestedMarketTab() ?? initialTab ?? "experts",
  );

  useEffect(() => {
    const onRequest = (event: Event) => {
      const requested = (event as CustomEvent<unknown>).detail;
      const next = isMarketTab(requested) ? requested : readRequestedMarketTab();
      clearRequestedMarketTab();
      if (next) setTab(next);
    };
    window.addEventListener(MARKET_TAB_EVENT, onRequest);
    return () => window.removeEventListener(MARKET_TAB_EVENT, onRequest);
  }, []);

  const pills = <MarketPills active={tab} onChange={setTab} />;

  return (
    <div className="um-market">
      {tab === "experts" && (
        <ExpertsTabContent pills={pills} onGoHome={onGoHome} onToast={onToast} />
      )}
      {tab === "skills" && <SkillsTab pills={pills} onToast={onToast} />}
      {tab === "connectors" && <ConnectorsTab pills={pills} onToast={onToast} />}
      {tab === "plugins" && (
        <PluginsTabContent pills={pills} sessionId={sessionId} onToast={onToast} />
      )}
    </div>
  );
}

function ExpertsTabContent({
  pills,
  onGoHome,
  onToast,
}: {
  pills: ReactNode;
  onGoHome?: () => void;
  onToast?: (message: string) => void;
}) {
  const slotImpls = useSlotComponents("placeholder.experts");
  const SlotImpl = slotImpls[0] as
    | ComponentType<{
        pills: ReactNode;
        onGoHome?: () => void;
        onToast?: (message: string) => void;
      }>
    | undefined;
  const Impl = SlotImpl ?? ExpertsTab;
  return <Impl pills={pills} onGoHome={onGoHome} onToast={onToast} />;
}

function PluginsTabContent({
  pills,
  sessionId,
  onToast,
}: {
  pills: ReactNode;
  sessionId?: string;
  onToast?: (message: string) => void;
}) {

  const slotImpls = useSlotComponents("placeholder.marketplace");
  const SlotImpl = slotImpls[0] as
    | ComponentType<{ sessionId?: string; onToast?: (m: string) => void }>
    | undefined;

  return (
    <div className="um-tab um-tab--plugins">
      <header className="um-topbar">
        <div className="um-topbar-left">{pills}</div>
      </header>
      <div className="um-tab-body">
        {SlotImpl ? (
          <SlotImpl sessionId={sessionId} onToast={onToast} />
        ) : (

          <MarketplacePanel sessionId={sessionId} onToast={onToast} />
        )}
      </div>
    </div>
  );
}
