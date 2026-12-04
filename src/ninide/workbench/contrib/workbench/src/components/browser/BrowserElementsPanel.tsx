/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { Copy, Crosshair, Eye, Search, Send } from "lucide-react";
import { Tooltip } from "@ninide/ui-primitives";
import type { BrowserInspectedElement } from "../../controller/browserController";

interface BrowserElementsPanelProps {
  element: BrowserInspectedElement | null;
  inspectMode: boolean;
  onToggleInspectMode: () => void;
  onInspectSelector: (selector: string) => void;
  onHighlightSelector: (selector: string) => void;
  onSendElementToAi: (element: BrowserInspectedElement) => void;
}

export function BrowserElementsPanel({
  element,
  inspectMode,
  onToggleInspectMode,
  onInspectSelector,
  onHighlightSelector,
  onSendElementToAi,
}: BrowserElementsPanelProps) {
  const [selectorInput, setSelectorInput] = useState("");

  return (
    <div className="browser-dev-panel">
      <div className="browser-dev-panel__toolbar">
        <Tooltip content={inspectMode ? "Stop picking element" : "Pick element in page (Ctrl+Shift+C)"} side="top">
          <button
            type="button"
            className={`browser-icon-btn${inspectMode ? " browser-icon-btn--active" : ""}`}
            onClick={onToggleInspectMode}
            aria-label="Pick element in page"
          >
            <Crosshair size={13} />
          </button>
        </Tooltip>

        <input
          type="text"
          className="browser-dev-panel__input"
          placeholder="CSS selector (e.g. #app, header button)..."
          value={selectorInput}
          onChange={(e) => setSelectorInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && selectorInput.trim()) {
              onInspectSelector(selectorInput.trim());
            }
          }}
        />

        <Tooltip content="Inspect selector" side="top">
          <button
            type="button"
            className="browser-icon-btn"
            aria-label="Inspect selector"
            disabled={!selectorInput.trim()}
            onClick={() => onInspectSelector(selectorInput.trim())}
          >
            <Search size={13} />
          </button>
        </Tooltip>

        {element && (
          <>
            <Tooltip content="Highlight selected element" side="top">
              <button
                type="button"
                className="browser-icon-btn"
                aria-label="Highlight selected element"
                onClick={() => onHighlightSelector(element.selector)}
              >
                <Eye size={13} />
              </button>
            </Tooltip>
            <Tooltip content="Copy CSS selector" side="top">
              <button
                type="button"
                className="browser-icon-btn"
                aria-label="Copy CSS selector"
                onClick={() => navigator.clipboard?.writeText(element.selector).catch(() => {})}
              >
                <Copy size={13} />
              </button>
            </Tooltip>
            <Tooltip content="Send inspected DOM & styles to AI" side="top">
              <button
                type="button"
                className="browser-icon-btn browser-icon-btn--active"
                aria-label="Send element to AI"
                onClick={() => onSendElementToAi(element)}
              >
                <Send size={13} />
              </button>
            </Tooltip>
          </>
        )}
      </div>

      {!element ? (
        <div className="browser-preview__console-empty">
          Click the crosshair icon (or right-click -&gt; Inspect Element) to inspect DOM, box model, and CSS rules.
        </div>
      ) : (
        <div className="browser-elements-grid">
          <div className="browser-elements-section">
            <div className="browser-elements-section__title">
              &lt;{element.tagName}&gt; · <code>{element.selector}</code>
            </div>
            <div className="browser-elements-meta">
              <span>Size: {element.bounds.width}x{element.bounds.height}</span>
              <span>Pos: ({element.bounds.x}, {element.bounds.y})</span>
              {element.boxModel && (
                <>
                  <span>Margin: {element.boxModel.margin}</span>
                  <span>Padding: {element.boxModel.padding}</span>
                </>
              )}
              {element.accessible?.role && <span>Role: {element.accessible.role}</span>}
            </div>
            {element.outerHtml && (
              <pre className="browser-code-block">{element.outerHtml}</pre>
            )}
          </div>

          <div className="browser-elements-section">
            <div className="browser-elements-section__title">Computed &amp; Matched CSS</div>
            <div className="browser-kv-list">
              {Object.entries(element.computedStyle).map(([name, value]) => (
                <div key={name} className="browser-kv-row">
                  <span className="browser-kv-key">{name}</span>
                  <span className="browser-kv-val">{value}</span>
                </div>
              ))}
            </div>
            {element.matchedRules.length > 0 && (
              <div className="browser-matched-rules">
                {element.matchedRules.slice(0, 8).map((rule, idx) => (
                  <div key={`${rule.selector}-${idx}`} className="browser-matched-rule">
                    <div className="browser-matched-rule__sel">{rule.selector}</div>
                    {rule.properties.slice(0, 6).map((p, pIdx) => (
                      <div key={`${p.name}-${pIdx}`} className="browser-kv-row">
                        <span className="browser-kv-key">{p.name}</span>
                        <span className="browser-kv-val">{p.value}</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
