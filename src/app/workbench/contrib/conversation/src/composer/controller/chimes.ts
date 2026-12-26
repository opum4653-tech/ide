/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { marked, type Token, type Tokens } from "marked";
import type { AgentRuntimeConfig } from "@app/contract/ninsorAgentClient";

export type ChimeEventKind = "taskSent" | "resultArrives" | "needsDecision" | "error";

let sharedAudioCtx: AudioContext | null = null;

function ensureAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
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

  try {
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
  } catch {
    return false;
  }
}

function extractTokenText(token: Token, skipCodeBlocks: boolean, parts: string[]): void {
  switch (token.type) {
    case "code":
      parts.push(skipCodeBlocks ? " code block omitted. " : ` ${token.text} `);
      return;
    case "codespan":
      parts.push(token.text);
      return;
    case "html":
    case "hr":
    case "space":
      parts.push(" ");
      return;
    case "br":
      parts.push(" ");
      return;
    case "table": {
      const table = token as Tokens.Table;
      for (const cell of table.header) {
        for (const child of cell.tokens) extractTokenText(child, skipCodeBlocks, parts);
        parts.push(" ");
      }
      for (const row of table.rows) {
        for (const cell of row) {
          for (const child of cell.tokens) extractTokenText(child, skipCodeBlocks, parts);
          parts.push(" ");
        }
      }
      return;
    }
    case "list": {
      const list = token as Tokens.List;
      for (const item of list.items) {
        for (const child of item.tokens) extractTokenText(child, skipCodeBlocks, parts);
        parts.push(" ");
      }
      return;
    }
    default: {
      const withTokens = token as { tokens?: Token[]; text?: string };
      if (Array.isArray(withTokens.tokens) && withTokens.tokens.length > 0) {
        for (const child of withTokens.tokens) extractTokenText(child, skipCodeBlocks, parts);
        if (token.type === "paragraph" || token.type === "heading" || token.type === "blockquote") {
          parts.push(" ");
        }
        return;
      }
      if (typeof withTokens.text === "string") {
        parts.push(withTokens.text);
      }
    }
  }
}

export function stripMarkdownForSpeech(raw: string, skipCodeBlocks = true): string {
  const tokens = marked.lexer(raw);
  const parts: string[] = [];
  for (const token of tokens) {
    extractTokenText(token, skipCodeBlocks, parts);
  }
  return parts.join("").replace(/\s+/gu, " ").trim();
}

const SPEECH_CHUNK_MAX_CHARS = 1200;

/** Splits long text at sentence or word boundaries so every chunk fits one utterance. */
export function splitSpeechIntoChunks(text: string, maxChars = SPEECH_CHUNK_MAX_CHARS): string[] {
  const limit = Math.max(200, maxChars);
  if (text.length <= limit) return text ? [text] : [];
  const chunks: string[] = [];
  let rest = text.trim();
  while (rest.length > limit) {
    const window = rest.slice(0, limit);
    const sentenceEnd = Math.max(window.lastIndexOf(". "), window.lastIndexOf("! "), window.lastIndexOf("? "), window.lastIndexOf("। "));
    const breakAt = sentenceEnd > limit * 0.4 ? sentenceEnd + 1 : (window.lastIndexOf(" ") > limit * 0.4 ? window.lastIndexOf(" ") : limit);
    chunks.push(rest.slice(0, breakAt).trim());
    rest = rest.slice(breakAt).trim();
  }
  if (rest) chunks.push(rest);
  return chunks.filter(Boolean);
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
    const chunks = splitSpeechIntoChunks(prepared);
    let matched: SpeechSynthesisVoice | undefined;
    if (config?.voiceName) {
      const voices = window.speechSynthesis.getVoices();
      matched = voices.find((v) => v.name === config.voiceName || v.voiceURI === config.voiceName);
    }
    for (const chunk of chunks) {
      const utterance = new SpeechSynthesisUtterance(chunk);
      utterance.rate = Math.min(2, Math.max(0.5, config?.voiceSpeed ?? 1));
      if (config?.voiceLanguage && config.voiceLanguage !== "auto") {
        utterance.lang = config.voiceLanguage;
      }
      if (matched) utterance.voice = matched;
      window.speechSynthesis.speak(utterance);
    }
    return chunks.length > 0;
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
