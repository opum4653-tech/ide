/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import { WorkingDot } from "./chatview/WorkingDot";
import { useLocale } from "@ninide/ui-locale/client";
import { LOADING_TIPS } from "@ninide/platform/loading-tips";
import { phaseLabel, type AgentPhase } from "@ninide/agent-rpc/stream/agent-phase";
import { useSessionStore } from "@ninide/ui-state/session-store";

const PREPARING_KEY = "chat.loading.preparing";
const PREPARING_DURATION_MS = 1200;
const TIP_INITIAL_DELAY_MS = 3500;
const TIP_ROTATION_INTERVAL_MS = 9000;

const THINKING_VERB_KEYS: readonly string[] = Array.from({ length: 14 }, (_, i) => `chat.loading.verb${i + 1}`);

function verbForPhase(phase: AgentPhase): string | null {
  if (!phase || phase.kind === "idle") return null;
  switch (phase.kind) {
    case "waiting_model":
      return null;  
    case "running_command":
      return "chat.loading.verb6";  
    case "running_tools":
      return null;
    default:
      return null;
  }
}

function usePreparingTransition(): boolean {
  const streaming = useSessionStore((s) => s.streaming);
  const [requesting, setRequesting] = useState(false);
  useEffect(() => {
    if (!streaming) {
      setRequesting(false);
      return;
    }
    const t = setTimeout(() => setRequesting(true), PREPARING_DURATION_MS);
    return () => clearTimeout(t);
  }, [streaming]);
  return requesting;
}

function useRotatingVerb(streaming: boolean, intervalMs: number): { keyName: string; key: number } {
  const [verb, setVerb] = useState<{ keyName: string; key: number }>(() => ({
    keyName: THINKING_VERB_KEYS[Math.floor(Math.random() * THINKING_VERB_KEYS.length)],
    key: 0,
  }));
  useEffect(() => {
    if (!streaming) return;
    const id = setInterval(() => {
      setVerb((v) => {
        const nextIdx =
          (THINKING_VERB_KEYS.indexOf(v.keyName) + 1 + Math.floor(Math.random() * 3)) %
          THINKING_VERB_KEYS.length;
        return { keyName: THINKING_VERB_KEYS[nextIdx], key: v.key + 1 };
      });
    }, intervalMs);
    return () => clearInterval(id);
  }, [streaming, intervalMs]);
  return verb;
}

function derivePhaseLabel(phase: AgentPhase): string | null {
  if (!phase || phase.kind === "idle") return null;
  if (phase.kind === "running_tools") {
    const names = phase.tools.map((t) => t.name);
    if (names.length === 0) return phaseLabel(phase);
    const visible = names.slice(0, 3);
    const suffix = names.length > 3 ? ` and ${names.length - 3} more` : "";
    return `Running ${names.length} tools: ${visible.join(", ")}${suffix}`;
  }
  return phaseLabel(phase);
}

function useRotatingTip(
  tips: string[],
  initialDelay: number,
  interval: number
): { text: string; key: number } | null {
  const [tip, setTip] = useState<{ text: string; key: number } | null>(null);
  const prevRef = useRef<string | null>(null);
  const tipsRef = useRef(tips);
  tipsRef.current = tips;

  useEffect(() => {
    let rotation: ReturnType<typeof setInterval> | undefined;
    const pick = () => {
      const pool = tipsRef.current;
      if (pool.length === 0) return;
      let next = pool[Math.floor(Math.random() * pool.length)];
      if (pool.length > 1 && next === prevRef.current) {
        next = pool[(pool.indexOf(next) + 1) % pool.length];
      }
      prevRef.current = next;
      setTip((t) => ({ text: next, key: (t?.key ?? 0) + 1 }));
    };
    const start = setTimeout(() => {
      pick();
      rotation = setInterval(pick, interval);
    }, initialDelay);
    return () => {
      clearTimeout(start);
      if (rotation) clearInterval(rotation);
    };
  }, [initialDelay, interval]);

  return tip;
}

function useElapsedSeconds(streaming: boolean): number {
  const [elapsed, setElapsed] = useState(0);
  const startedAtRef = useRef<number | null>(null);
  useEffect(() => {
    if (!streaming) {
      startedAtRef.current = null;
      setElapsed(0);
      return;
    }
    if (startedAtRef.current === null) startedAtRef.current = Date.now();
    const tick = () => {
      const startedAt = startedAtRef.current;
      if (startedAt !== null) setElapsed(Math.floor((Date.now() - startedAt) / 1000));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [streaming]);
  return elapsed;
}

function formatElapsed(s: number): string {
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}m ${r}s`;
}

export function LoadingRow() {
  const phase = useSessionStore((s) => s.phase);
  const streaming = useSessionStore((s) => s.streaming);
  const phaseLabelText = derivePhaseLabel(phase);
  const showPreparing = usePreparingTransition();
  const rotatingVerb = useRotatingVerb(streaming, 2400);
  const tip = useRotatingTip(LOADING_TIPS, TIP_INITIAL_DELAY_MS, TIP_ROTATION_INTERVAL_MS);
  const elapsed = useElapsedSeconds(streaming);
  const locale = useLocale();

  const verbOverride = verbForPhase(phase);
  const verbText = verbOverride ?? locale.t(rotatingVerb.keyName);
  const mainText = phaseLabelText ?? verbText ?? (showPreparing ? locale.t(PREPARING_KEY) : locale.t("chat.loading.waiting"));

  const showElapsed = elapsed > 2;

  return (
    <div className="msg__loading">
      <span className="msg__loading-main ob-shining-text">
        {mainText}
      </span>
      {null}
      <WorkingDot />
      {showElapsed && (
        <span className="msg__loading-elapsed" aria-live="polite">
          {formatElapsed(elapsed)}
        </span>
      )}
      {tip && (
        <span className="msg__loading-tip">
          <span className="msg__loading-sep" aria-hidden="true">·</span>
          <span className="msg__loading-tip-text" key={tip.key}>{tip.text}</span>
        </span>
      )}
    </div>
  );
}
