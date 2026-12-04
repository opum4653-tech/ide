/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { RefObject } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { Tooltip } from "@ninide/ui-primitives";
import { browserRpc, type BrowserStateSnapshot, type BrowserTabState } from "../../controller/browserController";

interface BrowserFindBarProps {
  activeTab: BrowserTabState;
  snapshot: BrowserStateSnapshot | null;
  findQuery: string;
  findInputRef: RefObject<HTMLInputElement>;
  onChangeQuery: (query: string) => void;
  onClose: () => void;
}

export function BrowserFindBar({
  activeTab,
  snapshot,
  findQuery,
  findInputRef,
  onChangeQuery,
  onClose,
}: BrowserFindBarProps) {
  return (
    <div className="browser-find-bar">
      <input
        ref={findInputRef}
        type="text"
        value={findQuery}
        placeholder="Find in page..."
        onChange={(e) => {
          const v = e.target.value;
          onChangeQuery(v);
          void browserRpc.findInPage(v, true, false, activeTab.tabId);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            void browserRpc.findInPage(findQuery, !e.shiftKey, true, activeTab.tabId);
          } else if (e.key === "Escape") {
            onClose();
            void browserRpc.stopFind(activeTab.tabId);
          }
        }}
      />
      <span className="browser-find-bar__count">
        {snapshot?.find?.tabId === activeTab.tabId ? `${snapshot.find.activeMatchOrdinal}/${snapshot.find.matches}` : "0/0"}
      </span>
      <Tooltip content="Previous match" side="top">
        <button type="button" className="browser-icon-btn" aria-label="Previous match" onClick={() => void browserRpc.findInPage(findQuery, false, true, activeTab.tabId)}>
          <ChevronUp size={12} />
        </button>
      </Tooltip>
      <Tooltip content="Next match" side="top">
        <button type="button" className="browser-icon-btn" aria-label="Next match" onClick={() => void browserRpc.findInPage(findQuery, true, true, activeTab.tabId)}>
          <ChevronDown size={12} />
        </button>
      </Tooltip>
      <Tooltip content="Close find bar" side="top">
        <button type="button" className="browser-icon-btn" aria-label="Close find bar" onClick={() => { onClose(); void browserRpc.stopFind(activeTab.tabId); }}>
          <X size={12} />
        </button>
      </Tooltip>
    </div>
  );
}
