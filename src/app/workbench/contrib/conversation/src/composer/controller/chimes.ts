/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentRuntimeConfig } from "@app/ui-contract/pi-client";

export type ChimeEventKind = "taskSent" | "resultArrives" | "needsDecision" | "error";

let sharedAudioCtx: AudioContext | null = null;

function ensureAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === "suspended") {
    void sharedAudioCtx.resume().catch(() => undefined);
  }
  return sharedAudioCtx;
}

const CHIME_PATTERNS: Record<ChimeEventKind, ReadonlyArray<{ freq: number; durationMs: number; delayMs: number }>> = {
  taskSent: [
    { freq: 523.25, durationMs: 70, delayMs: 0 },
    { freq: 659.25, durationMs: 90, delayMs: 65 },
  ],
  resultArrives: [
    { freq: 587.33, durationMs: 80, delayMs: 0 },
    { freq: 783.99, durationMs: 90, delayMs: 75 },
    { freq: 1046.5, durationMs: 140, delayMs: 150 },
  ],
  needsDecision: [
    { freq: 698.46, durationMs: 110, delayMs: 0 },
    { freq: 880, durationMs: 150, delayMs: 120 },
  ],
  error: [
    { freq: 329.63, durationMs: 120, delayMs: 0 },
    { freq: 246.94, durationMs: 180, delayMs: 115 },
  ],
};

export function playStatusChime(
  kind: ChimeEventKind,
  config?: Partial<AgentRuntimeConfig>,
  force = false,
): boolean {
  if (!force) {
    if (config?.chimeMuted) return false;
    if (kind === "taskSent" && config?.chimeTaskSent === false) return false;
    if (kind === "resultArrives" && config?.chimeResultArrives === false) return false;
    if (kind === "needsDecision" && config?.chimeNeedsDecision === false) return false;
    if (kind === "error" && config?.chimeError === false) return false;
  }

  const ctx = ensureAudioContext();
  if (!ctx) return false;

  const volume = Math.min(1, Math.max(0.05, config?.chimeVolume ?? 0.5));
  const now = ctx.currentTime;
  const notes = CHIME_PATTERNS[kind];

  for (const note of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(note.freq, now + note.delayMs / 1000);
    gain.gain.setValueAtTime(0.0001, now + note.delayMs / 1000);
    gain.gain.exponentialRampToValueAtTime(volume * 0.22, now + (note.delayMs + 15) / 1000);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (note.delayMs + note.durationMs) / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + note.delayMs / 1000);
    osc.stop(now + (note.delayMs + note.durationMs + 20) / 1000);
  }
  return true;
}

export function stripMarkdownForSpeech(raw: string, skipCodeBlocks = true): string {
  let cleaned = raw;
  if (skipCodeBlocks) {
    cleaned = cleaned.replace(/```[\s\S]*?```/gu, " code block omitted. ");
  }
  return cleaned
    .replace(/`([^`]+)`/gu, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/gu, "$1")
    .replace(/[*_~>#]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

export function speakAssistantReply(
  text: string,
  config?: Partial<AgentRuntimeConfig>,
  options?: { force?: boolean },
): boolean {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return false;
  if (!options?.force && !config?.voiceAutoRead) return false;
  if (config?.voiceChatEnabled === false && !options?.force) return false;

  const prepared = stripMarkdownForSpeech(text, config?.voiceSkipCodeBlocks ?? true);
  if (!prepared) return false;

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(prepared.slice(0, 1500));
    utterance.rate = Math.min(2, Math.max(0.5, config?.voiceSpeed ?? 1));
    if (config?.voiceLanguage && config.voiceLanguage !== "auto") {
      utterance.lang = config.voiceLanguage;
    }
    if (config?.voiceName) {
      const voices = window.speechSynthesis.getVoices();
      const matched = voices.find((v) => v.name === config.voiceName || v.voiceURI === config.voiceName);
      if (matched) utterance.voice = matched;
    }
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

export function stopSpeechSynthesis(): void {
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore synthesis errors
    }
  }
}
