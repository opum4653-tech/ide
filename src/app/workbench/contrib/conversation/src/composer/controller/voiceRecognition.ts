/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getNLSLanguage, localize } from "@app/nls";
import { invoke, listen } from "@app/platform/electron-api";
import {
  registerAsrProvider,
  createWebSpeechAsrProvider,
  getActiveAsr,
} from "@app/agent-rpc/voice-contract";

export interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: { transcript: string };
}
export interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}
export interface SpeechRecognitionErrorEventLike {
  error: string;
}
export interface VoiceRecognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  abort?: () => void;
  onresult: (e: SpeechRecognitionEventLike) => void;
  onerror: (e: SpeechRecognitionErrorEventLike) => void;
  onend: () => void;
}
type VoiceRecognitionCtor = new () => VoiceRecognition;

export function getSpeechRecognitionCtor(): VoiceRecognitionCtor | null {
  if (typeof window === "undefined") return null;

  const w = window as unknown as {
    SpeechRecognition?: VoiceRecognitionCtor;
    webkitSpeechRecognition?: VoiceRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function resolveVoiceLanguage(configured?: string): string {
  const trimmed = (configured ?? "").trim();
  if (trimmed && trimmed !== "auto") return trimmed;
  if (typeof navigator !== "undefined" && navigator.language) {
    return navigator.language;
  }
  const nls = getNLSLanguage();
  return nls === "en" ? "en-US" : (nls || "en-US");
}

export function extractSubmitKeywordMatch(
  transcript: string,
  keywords: readonly string[] | undefined,
): { matched: boolean; cleaned: string } {
  const trimmed = transcript.trimEnd();
  if (!trimmed || !keywords || keywords.length === 0) {
    return { matched: false, cleaned: transcript };
  }
  const lower = trimmed.toLowerCase();
  for (const rawKw of keywords) {
    const kw = rawKw.trim().toLowerCase();
    if (!kw) continue;
    const re = new RegExp(`(?:^|\\s)${kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[.!?]?$`, "i");
    if (re.test(lower)) {
      return {
        matched: true,
        cleaned: trimmed.replace(re, "").trimEnd(),
      };
    }
  }
  return { matched: false, cleaned: transcript };
}

let webSpeechAsrRegistered = false;
export function ensureWebSpeechAsrRegistered(): void {
  if (webSpeechAsrRegistered) return;
  webSpeechAsrRegistered = true;
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) return;
  registerAsrProvider(
    createWebSpeechAsrProvider({
      isAvailable: () => getSpeechRecognitionCtor() !== null,
      createRecognition: (lang) => {
        const rec = new Ctor();
        rec.lang = lang;
        rec.interimResults = true;
        rec.continuous = false;
        return rec as never;
      },
    }),
  );
}

export interface ToggleVoiceDeps {
  listening: boolean;
  setListening: (v: boolean) => void;
  setStarting?: (v: boolean) => void;
  recognitionRef: { current: VoiceRecognition | null };
  updateText: (next: string | ((prev: string) => string)) => void;
  language?: string;
  microphoneId?: string;
  submitKeywords?: readonly string[];
  onSubmitKeyword?: () => void;
  onAudioLevels?: (levels: [number, number, number]) => void;
  onToast?: (msg: string) => void;
  onPlaceholder?: (label: string) => void;
}

interface MicMonitorHandle {
  stop: () => void;
}

async function startMicAudioMonitor(
  microphoneId: string | undefined,
  onAudioLevels?: (levels: [number, number, number]) => void,
): Promise<MicMonitorHandle | null> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    return null;
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: microphoneId && microphoneId !== "default"
      ? { deviceId: { exact: microphoneId }, echoCancellation: true, noiseSuppression: true }
      : { echoCancellation: true, noiseSuppression: true },
  });

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return {
      stop: () => {
        stream.getTracks().forEach((t) => t.stop());
      },
    };
  }

  const ctx = new AudioCtx();
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 64;
  analyser.smoothingTimeConstant = 0.55;
  source.connect(analyser);

  const bins = new Uint8Array(analyser.frequencyBinCount);
  let rafId = 0;
  let stopped = false;

  const sample = () => {
    if (stopped) return;
    analyser.getByteFrequencyData(bins);
    const avg = (from: number, to: number) => {
      let sum = 0;
      const count = Math.max(1, to - from);
      for (let i = from; i < to && i < bins.length; i++) sum += bins[i]!;
      return Math.min(1, Math.max(0.24, (sum / count / 255) * 1.9 + 0.24));
    };
    onAudioLevels?.([avg(1, 5), avg(5, 11), avg(11, 18)]);
    rafId = requestAnimationFrame(sample);
  };
  rafId = requestAnimationFrame(sample);

  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      cancelAnimationFrame(rafId);
      onAudioLevels?.([0.28, 0.42, 0.28]);
      try {
        source.disconnect();
      } catch {
        // ignore
      }
      void ctx.close().catch(() => undefined);
      stream.getTracks().forEach((t) => t.stop());
    },
  };
}

export function toggleVoice(deps: ToggleVoiceDeps): void {
  if (deps.listening) {
    deps.recognitionRef.current?.stop();
    return;
  }

  const lang = resolveVoiceLanguage(deps.language);
  let recStopped = false;
  let unlistenDesktop: (() => void) | null = null;
  let micMonitor: MicMonitorHandle | null = null;
  let speechEngine: { stop: () => void; abort?: () => void } | null = null;

  const stopAll = () => {
    if (recStopped) return;
    recStopped = true;
    if (unlistenDesktop) {
      unlistenDesktop();
      unlistenDesktop = null;
      void invoke("voice:stop").catch(() => undefined);
    }
    try {
      speechEngine?.stop();
    } catch {
      // ignore
    }
    micMonitor?.stop();
    micMonitor = null;
    deps.recognitionRef.current = null;
    deps.onAudioLevels?.([0.28, 0.42, 0.28]);
    deps.setStarting?.(false);
    deps.setListening(false);
  };

  deps.recognitionRef.current = {
    lang,
    interimResults: true,
    continuous: true,
    start: () => {},
    stop: stopAll,
    abort: stopAll,
  } as VoiceRecognition;
  deps.setStarting?.(true);
  deps.setListening(true);

  let initialText: string | null = null;
  let finalText = "";
  const joinParts = (left: string, right: string): string => {
    const r = right.trim();
    if (!r) return left;
    if (!left) return r;
    return /\s$/.test(left) ? `${left}${r}` : `${left} ${r}`;
  };
  void (async () => {
    try {
      unlistenDesktop = await listen<{ type: string; level?: number; text?: string; message?: string }>(
        "voice://event",
        (rawEv) => {
          const ev = rawEv?.payload;
          if (recStopped || !ev) return;
          if (ev.type === "level" && typeof ev.level === "number") {
            const norm = Math.min(1, Math.max(0.24, (ev.level / 100) * 1.4 + 0.24));
            deps.onAudioLevels?.([
              Math.max(0.24, norm * 0.78),
              norm,
              Math.max(0.24, norm * 0.85),
            ]);
          } else if (ev.type === "interim" && typeof ev.text === "string") {
            const interimText = ev.text;
            deps.updateText((prev) => {
              if (initialText === null) initialText = prev;
              const committed = joinParts(initialText, finalText);
              return joinParts(committed, interimText);
            });
          } else if (ev.type === "final" && typeof ev.text === "string") {
            finalText = joinParts(finalText, ev.text);
            let shouldSubmit = false;
            deps.updateText((prev) => {
              if (initialText === null) initialText = prev;
              const committed = joinParts(initialText, finalText);
              const checked = extractSubmitKeywordMatch(committed, deps.submitKeywords);
              shouldSubmit = checked.matched;
              return checked.cleaned;
            });
            if (shouldSubmit && deps.onSubmitKeyword) {
              stopAll();
              setTimeout(() => deps.onSubmitKeyword?.(), 30);
            }
          } else if (ev.type === "error" && ev.message) {
            deps.onToast?.(localize("voice.recognitionError", "Voice recognition error: {0}", ev.message));
          } else if (ev.type === "end") {
            stopAll();
          }
        },
      );
      const res = await invoke<{ ok?: boolean }>("voice:start", { lang });
      if (res?.ok) {
        deps.setStarting?.(false);
        return;
      }
    } catch {
      // Fallback to browser SpeechRecognition / WebAudio on non-desktop or non-Windows
    }

    if (recStopped) return;
    if (unlistenDesktop) {
      unlistenDesktop();
      unlistenDesktop = null;
    }

    try {
      const handle = await Promise.race([
        startMicAudioMonitor(deps.microphoneId, deps.onAudioLevels),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
      ]);
      if (recStopped) {
        handle?.stop();
        return;
      }
      micMonitor = handle;
    } catch {
      // ignore if audio monitor unavailable
    }

    ensureWebSpeechAsrRegistered();
    const provider = getActiveAsr();
    if (provider) {
      const stopProvider = provider.listen(lang, {
        onInterim: (interim: string) => {
          deps.updateText((prev) => {
            if (initialText === null) initialText = prev;
            const committed = joinParts(initialText, finalText);
            return joinParts(committed, interim);
          });
        },
        onFinal: (text: string) => {
          finalText = joinParts(finalText, text);
          let shouldSubmit = false;
          deps.updateText((prev) => {
            if (initialText === null) initialText = prev;
            const committed = joinParts(initialText, finalText);
            const checked = extractSubmitKeywordMatch(committed, deps.submitKeywords);
            shouldSubmit = checked.matched;
            return checked.cleaned;
          });
          if (shouldSubmit && deps.onSubmitKeyword) {
            stopAll();
            setTimeout(() => deps.onSubmitKeyword?.(), 30);
          }
        },
        onError: (reason: string) => {
          if (reason === "network" || reason === "aborted") return;
          if (reason === "not-allowed") {
            stopAll();
            deps.onToast?.(localize("voice.permissionDenied", "Microphone permission not granted"));
          }
        },
        onEnd: () => {},
      });
      speechEngine = { stop: stopProvider };
    }
    deps.setStarting?.(false);
  })();
}
