/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type TtsStatus = "idle" | "speaking" | "paused" | "error";

export type AsrStatus = "idle" | "listening" | "error";

export interface TtsProvider {
  id: string;
   
  speak(text: string, lang: string, opts?: { rate?: number; pitch?: number }): () => void;
   
  isAvailable(): boolean;
}

export interface AsrProvider {
  id: string;

  listen(
    lang: string,
    handlers: {
      onInterim?: (text: string) => void;
      onFinal?: (text: string) => void;
      onError?: (reason: string) => void;
      onEnd?: () => void;
    },
  ): () => void;
   
  isAvailable(): boolean;
}

interface VoiceRegistry {
  tts: TtsProvider[];
  asr: AsrProvider[];
}

const registry: VoiceRegistry = { tts: [], asr: [] };

export function registerTtsProvider(p: TtsProvider): void {
  registry.tts = [p, ...registry.tts.filter((x) => x.id !== p.id)];
}

export function registerAsrProvider(p: AsrProvider): void {
  registry.asr = [p, ...registry.asr.filter((x) => x.id !== p.id)];
}

export function resetVoiceRegistry(): void {
  registry.tts = [];
  registry.asr = [];
}

export function getActiveTts(): TtsProvider | null {
  return registry.tts.find((p) => p.isAvailable()) ?? null;
}

export function getActiveAsr(): AsrProvider | null {
  return registry.asr.find((p) => p.isAvailable()) ?? null;
}

export function listProviderIds(): { tts: string[]; asr: string[] } {
  return {
    tts: registry.tts.map((p) => p.id),
    asr: registry.asr.map((p) => p.id),
  };
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  abort?: () => void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: Array<{ isFinal: boolean; 0: { transcript: string } }>;
}
interface SpeechRecognitionErrorEventLike {
  error: string;
}
interface SpeechSynthesisLike {
  cancel(): void;
  speak(utter: { rate?: number; pitch?: number; lang?: string; onend?: () => void; onerror?: () => void }): void;
}

export function createWebSpeechAsrProvider(deps: {
  isAvailable: () => boolean;
  createRecognition: (lang: string) => SpeechRecognitionLike;
}): AsrProvider {
  return {
    id: "web-speech-asr",
    isAvailable: deps.isAvailable,
    listen(lang, handlers) {
      const rec = deps.createRecognition(lang);
      let finalText = "";
      rec.onresult = (event) => {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const r = event.results[i];
          if (r.isFinal) finalText += r[0].transcript;
          else interim += r[0].transcript;
        }
        if (interim) handlers.onInterim?.(interim);
        if (finalText) handlers.onFinal?.(finalText);
      };
      rec.onerror = (e) => handlers.onError?.(e.error);
      rec.onend = () => handlers.onEnd?.();
      try {
        rec.start();
      } catch {
        handlers.onError?.("start-failed");
      }
      return () => {
        try {
          rec.stop();
        } catch {
           
        }
      };
    },
  };
}

export function createWebSpeechTtsProvider(deps: {
  isAvailable: () => boolean;
  createUtterance: (text: string, lang: string, opts?: { rate?: number; pitch?: number }) => {
    rate?: number;
    pitch?: number;
    lang?: string;
    onend?: () => void;
    onerror?: () => void;
  };
  synth: SpeechSynthesisLike;
}): TtsProvider {
  return {
    id: "web-speech-tts",
    isAvailable: deps.isAvailable,
    speak(text, lang, opts) {
      const u = deps.createUtterance(text, lang, opts);
      deps.synth.cancel();
      deps.synth.speak(u);
      return () => deps.synth.cancel();
    },
  };
}

export function nextTtsStatus(from: TtsStatus, action: "start" | "stop" | "pause" | "resume" | "fail"): TtsStatus {
  switch (action) {
    case "start":
      return from === "idle" || from === "paused" ? "speaking" : from;
    case "stop":
      return from === "speaking" || from === "paused" ? "idle" : from;
    case "pause":
      return from === "speaking" ? "paused" : from;
    case "resume":
      return from === "paused" ? "speaking" : from;
    case "fail":
      return "error";
  }
}

export function nextAsrStatus(from: AsrStatus, action: "start" | "stop" | "fail"): AsrStatus {
  switch (action) {
    case "start":
      return from === "idle" ? "listening" : from;
    case "stop":
      return from === "listening" ? "idle" : from;
    case "fail":
      return "error";
  }
}
