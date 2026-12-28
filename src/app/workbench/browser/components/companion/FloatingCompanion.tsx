/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import { Square, X } from "lucide-react";
import { invoke, listenSafe } from "@app/platform/electronApi";
import { initializeThemeSync, syncThemePolarity } from "@app/theme/client";
import {
  buildCompanionMouthPath,
  computeBlinkScaleY,
  computeIdleGlanceOffset,
  resolveCompanionMood,
  type CompanionOverlayPayload,
} from "./companionFace";

const INITIAL_STATE: CompanionOverlayPayload = {
  active: true,
  working: false,
  status: "idle",
  lookX: 0,
  lookY: 0,
};

export function FloatingCompanion() {
  const [payload, setPayload] = useState<CompanionOverlayPayload>(INITIAL_STATE);
  const [hovered, setHovered] = useState(false);
  const [gaze, setGaze] = useState({ x: 0, y: 0 });
  const [blinkY, setBlinkY] = useState(1);

  const targetGazeRef = useRef({ x: 0, y: 0 });
  const currentGazeRef = useRef({ x: 0, y: 0 });
  const lastPointerChangeRef = useRef(Date.now());
  const dragRef = useRef<{ startX: number; startY: number } | null>(null);

  useEffect(() => {
    let active = true;
    const onStorage = () => initializeThemeSync();
    window.addEventListener("storage", onStorage);

    void invoke<CompanionOverlayPayload>("computerUse:companion-state")
      .then((snap) => {
        if (!active || !snap || typeof snap !== "object") return;
        if (typeof snap.isDark === "boolean") syncThemePolarity(snap.isDark);
        setPayload(snap);
        targetGazeRef.current = { x: snap.lookX ?? 0, y: snap.lookY ?? 0 };
      })
      .catch(() => undefined);

    let unlisten: (() => void) | null = null;
    void listenSafe<CompanionOverlayPayload>("computerUse:companion-event", (event) => {
      const ev = event?.payload;
      if (!active || !ev || typeof ev !== "object") return;
      if (typeof ev.isDark === "boolean") syncThemePolarity(ev.isDark);
      const prev = targetGazeRef.current;
      if (Math.hypot((ev.lookX ?? 0) - prev.x, (ev.lookY ?? 0) - prev.y) > 0.03) {
        lastPointerChangeRef.current = Date.now();
      }
      targetGazeRef.current = { x: ev.lookX ?? 0, y: ev.lookY ?? 0 };
      setPayload(ev);
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      active = false;
      window.removeEventListener("storage", onStorage);
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      const now = Date.now();
      const idleMs = now - lastPointerChangeRef.current;
      const glance = computeIdleGlanceOffset(now, idleMs);
      const goalX = Math.max(-1, Math.min(1, targetGazeRef.current.x + glance.x * 0.65));
      const goalY = Math.max(-1, Math.min(1, targetGazeRef.current.y + glance.y * 0.65));
      currentGazeRef.current.x += (goalX - currentGazeRef.current.x) * 0.22;
      currentGazeRef.current.y += (goalY - currentGazeRef.current.y) * 0.22;
      setGaze({ x: currentGazeRef.current.x, y: currentGazeRef.current.y });
      setBlinkY(computeBlinkScaleY(now));
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!dragRef.current) return;
      if ((e.buttons & 1) === 0) {
        dragRef.current = null;
        return;
      }
      const dx = e.screenX - dragRef.current.startX;
      const dy = e.screenY - dragRef.current.startY;
      if (dx !== 0 || dy !== 0) {
        dragRef.current.startX = e.screenX;
        dragRef.current.startY = e.screenY;
        void invoke("computerUse:companion-move", { deltaX: dx, deltaY: dy }).catch(() => undefined);
      }
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("blur", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("blur", onUp);
    };
  }, []);

  const mood = resolveCompanionMood(payload.working, payload.status);
  const working = mood === "working";
  const pupilOffsetX = gaze.x * 2.8;
  const pupilOffsetY = gaze.y * 3.0;
  const mouthPath = buildCompanionMouthPath(mood);

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest("button")) return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        dragRef.current = { startX: e.screenX, startY: e.screenY };
      }}
      onPointerUp={(e) => {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
        dragRef.current = null;
      }}
      title={working ? "Working — drag to move" : "Idle — drag to move"}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        borderRadius: "24%",
        background: "var(--wb-card-bg)",
        boxShadow: "0 2px 10px var(--wb-palette-black-20)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "grab",
        userSelect: "none",
        overflow: "hidden",
      }}
    >
      <svg
        viewBox="0 0 100 100"
        width="100%"
        height="100%"
        aria-label={working ? "Computer Use companion working" : "Computer Use companion idle"}
        style={{ display: "block" }}
      >
        {/* Left Eye */}
        <g transform={`translate(34, 37) scale(1, ${blinkY})`}>
          <ellipse cx="0" cy="0" rx="7.5" ry="8.8" fill="var(--wb-bg-primary)" stroke="var(--wb-text-strong)" strokeWidth="2.2" />
          <ellipse cx={pupilOffsetX} cy={pupilOffsetY} rx="3.5" ry="4.1" fill="var(--wb-text-strong)" />
          <rect x={pupilOffsetX + 0.5} y={pupilOffsetY - 2.1} width="1.9" height="1.9" rx="0.7" fill="var(--wb-bg-primary)" />
        </g>
        {/* Right Eye */}
        <g transform={`translate(66, 37) scale(1, ${blinkY})`}>
          <ellipse cx="0" cy="0" rx="7.5" ry="8.8" fill="var(--wb-bg-primary)" stroke="var(--wb-text-strong)" strokeWidth="2.2" />
          <ellipse cx={pupilOffsetX} cy={pupilOffsetY} rx="3.5" ry="4.1" fill="var(--wb-text-strong)" />
          <rect x={pupilOffsetX + 0.5} y={pupilOffsetY - 2.1} width="1.9" height="1.9" rx="0.7" fill="var(--wb-bg-primary)" />
        </g>
        {/* Brows when sad/idle */}
        {!working && (
          <>
            <path d="M 27 24 Q 34 21 41 24" fill="none" stroke="var(--wb-text-medium)" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M 59 24 Q 66 21 73 24" fill="none" stroke="var(--wb-text-medium)" strokeWidth="2.4" strokeLinecap="round" />
          </>
        )}
        {/* Mouth: smile when working, sad when idle */}
        <path
          d={mouthPath}
          fill="none"
          stroke={working ? "var(--wb-brand)" : "var(--wb-text-medium)"}
          strokeWidth="3.6"
          strokeLinecap="round"
        />
      </svg>

      {hovered && (
        <button
          type="button"
          onClick={() => {
            const ch = working ? "computerUse:companion-stop" : "computerUse:companion-dismiss";
            void invoke(ch).catch(() => undefined);
          }}
          aria-label={working ? "Stop" : "Close"}
          title={working ? "Stop (Ctrl+Shift+Esc)" : "Hide companion"}
          style={{
            position: "absolute",
            top: "4px",
            right: "4px",
            width: "14px",
            height: "14px",
            borderRadius: "4px",
            border: "none",
            padding: 0,
            background: "var(--wb-bg-hover)",
            color: "var(--wb-text-strong)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
          }}
        >
          {working ? <Square size={8} fill="currentColor" aria-hidden="true" /> : <X size={9} aria-hidden="true" />}
        </button>
      )}
    </div>
  );
}
