/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { CursorPointerGraphic } from "@app/primitives";
import { getComputerUseCursorTheme, type ComputerUseCursorThemeId } from "@app/platformAgent/common";
import { invoke, listenSafe } from "@app/platform/electronApi";
import { initializeThemeSync, syncThemePolarity } from "@app/theme/client";

interface CursorOverlayPayload {
  visible?: boolean;
  x?: number;
  y?: number;
  themeId?: ComputerUseCursorThemeId;
  isDark?: boolean;
}

export function CursorOverlayApp() {
  const [cursor, setCursor] = useState<CursorOverlayPayload>({ visible: false });

  useEffect(() => {
    let active = true;
    const onStorage = () => initializeThemeSync();
    window.addEventListener("storage", onStorage);

    void invoke<CursorOverlayPayload>("computerUse:cursor-state")
      .then((snap) => {
        if (!active || !snap || typeof snap !== "object") return;
        if (typeof snap.isDark === "boolean") syncThemePolarity(snap.isDark);
        setCursor(snap);
      })
      .catch(() => undefined);

    let unlisten: (() => void) | null = null;
    void listenSafe<CursorOverlayPayload>("computerUse:cursor-event", (event) => {
      const payload = event?.payload;
      if (!active) return;
      if (!payload || typeof payload !== "object") {
        setCursor({ visible: false });
        return;
      }
      if (typeof payload.isDark === "boolean") syncThemePolarity(payload.isDark);
      setCursor(payload);
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      active = false;
      window.removeEventListener("storage", onStorage);
      unlisten?.();
    };
  }, []);

  const theme = getComputerUseCursorTheme(cursor.themeId);
  const visible = Boolean(cursor.visible && typeof cursor.x === "number" && typeof cursor.y === "number");
  const tx = visible ? Math.round((cursor.x ?? 0) - theme.hotspotX) : -9999;
  const ty = visible ? Math.round((cursor.y ?? 0) - theme.hotspotY) : -9999;

  return (
    <div
      style={{
        width: "100vw",
        height: "100vh",
        overflow: "hidden",
        pointerEvents: "none",
        userSelect: "none",
        background: "transparent",
      }}
    >
      <CursorPointerGraphic
        themeId={theme.id}
        style={{
          position: "fixed",
          left: 0,
          top: 0,
          display: visible ? "block" : "none",
          pointerEvents: "none",
          transform: `translate(${tx}px, ${ty}px)`,
          transition: "transform 120ms cubic-bezier(0.22, 1, 0.36, 1)",
          filter: "drop-shadow(0 1px 2px var(--wb-palette-black-50))",
        }}
      />
    </div>
  );
}
