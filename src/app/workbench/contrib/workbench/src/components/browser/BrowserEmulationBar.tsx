/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { Hand, Monitor, Moon, RotateCcw, RotateCw, Smartphone, Sun, Wifi } from "lucide-react";
import { Select, Tooltip } from "@app/ui-primitives";
import type {
  BrowserColorScheme,
  BrowserEmulationState,
  BrowserNetworkConditionPreset,
} from "../../controller/browserController";

interface BrowserEmulationBarProps {
  emulation?: BrowserEmulationState;
  onChange: (patch: Partial<BrowserEmulationState> & { rotate?: boolean; reset?: boolean }) => void;
}

export function BrowserEmulationBar({ emulation, onChange }: BrowserEmulationBarProps) {
  const cur: BrowserEmulationState = emulation ?? {
    preset: "desktop",
    width: 0,
    height: 0,
    deviceScaleFactor: 1,
    mobile: false,
    hasTouch: false,
    colorScheme: "auto",
    networkPreset: "online",
  };
  const [widthInput, setWidthInput] = useState(String(cur.width || ""));
  const [heightInput, setHeightInput] = useState(String(cur.height || ""));

  useEffect(() => {
    setWidthInput(cur.width > 0 ? String(cur.width) : "");
    setHeightInput(cur.height > 0 ? String(cur.height) : "");
  }, [cur.width, cur.height]);

  const commitDimensions = () => {
    const w = Number(widthInput) || 0;
    const h = Number(heightInput) || 0;
    onChange({ width: w, height: h });
  };

  const nextColorScheme = (): BrowserColorScheme => {
    if (cur.colorScheme === "auto") return "light";
    if (cur.colorScheme === "light") return "dark";
    return "auto";
  };

  return (
    <div className="browser-emulation-bar" role="region" aria-label="Device and network emulation">
      <div className="browser-emulation-bar__group">
        <Smartphone size={12} aria-hidden="true" />
        <Select
          className="browser-emulation-bar__select"
          aria-label="Device preset"
          value={cur.preset}
          onValueChange={(val) => onChange({ preset: val })}
          align="left"
        >
          <option value="desktop">Responsive (Auto)</option>
          <option value="laptop">Laptop (1280x800)</option>
          <option value="tablet">Tablet (768x1024)</option>
          <option value="mobile">Mobile (390x844)</option>
          {cur.preset === "custom" && <option value="custom">Custom</option>}
        </Select>

        <input
          type="number"
          min={0}
          max={3840}
          placeholder="W"
          aria-label="Viewport width"
          className="browser-emulation-bar__dim"
          value={widthInput}
          onChange={(e) => setWidthInput(e.target.value)}
          onBlur={commitDimensions}
          onKeyDown={(e) => { if (e.key === "Enter") commitDimensions(); }}
        />
        <span className="browser-emulation-bar__sep">x</span>
        <input
          type="number"
          min={0}
          max={3840}
          placeholder="H"
          aria-label="Viewport height"
          className="browser-emulation-bar__dim"
          value={heightInput}
          onChange={(e) => setHeightInput(e.target.value)}
          onBlur={commitDimensions}
          onKeyDown={(e) => { if (e.key === "Enter") commitDimensions(); }}
        />

        <Tooltip content="Rotate viewport orientation" side="top">
          <button
            type="button"
            className="browser-icon-btn"
            aria-label="Rotate viewport dimensions"
            disabled={cur.width <= 0 || cur.height <= 0}
            onClick={() => onChange({ rotate: true })}
          >
            <RotateCw size={12} />
          </button>
        </Tooltip>
      </div>

      <div className="browser-emulation-bar__group">
        <Tooltip content={cur.hasTouch ? "Disable touch emulation" : "Enable touch emulation"} side="top">
          <button
            type="button"
            className={`browser-icon-btn${cur.hasTouch ? " browser-icon-btn--active" : ""}`}
            aria-label="Toggle touch event emulation"
            onClick={() => onChange({ hasTouch: !cur.hasTouch })}
          >
            <Hand size={12} />
          </button>
        </Tooltip>

        <Tooltip content={`Color scheme: ${cur.colorScheme} (click to cycle)`} side="top">
          <button
            type="button"
            className={`browser-icon-btn${cur.colorScheme !== "auto" ? " browser-icon-btn--active" : ""}`}
            aria-label={`Color scheme ${cur.colorScheme}`}
            onClick={() => onChange({ colorScheme: nextColorScheme() })}
          >
            {cur.colorScheme === "dark" ? (
              <Moon size={12} />
            ) : cur.colorScheme === "light" ? (
              <Sun size={12} />
            ) : (
              <Monitor size={12} />
            )}
          </button>
        </Tooltip>

        <Wifi size={12} aria-hidden="true" />
        <Select
          className="browser-emulation-bar__select"
          aria-label="Network throttling"
          value={cur.networkPreset}
          onValueChange={(val) => onChange({ networkPreset: val as BrowserNetworkConditionPreset })}
          align="right"
        >
          <option value="online">Online</option>
          <option value="fast3g">Fast 3G</option>
          <option value="slow3g">Slow 3G</option>
          <option value="offline">Offline</option>
        </Select>

        <Tooltip content="Reset all device and network overrides" side="top">
          <button
            type="button"
            className="browser-icon-btn"
            aria-label="Reset overrides"
            onClick={() => onChange({ reset: true })}
          >
            <RotateCcw size={12} />
          </button>
        </Tooltip>
      </div>
    </div>
  );
}
