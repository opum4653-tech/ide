/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getNLSLanguage, localize } from "@ninide/nls";
import {
  registerAsrProvider,
  createWebSpeechAsrProvider,
} from "@ninide/agent-rpc/voice-contract";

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

import { getActiveAsr } from "@ninide/agent-rpc/voice-contract";

export interface ToggleVoiceDeps {
  listening: boolean;
  setListening: (v: boolean) => void;
  recognitionRef: { current: VoiceRecognition | null };
  updateText: (next: string | ((prev: string) => string)) => void;
  onToast?: (msg: string) => void;
  onPlaceholder?: (label: string) => void;
}

export function toggleVoice(deps: ToggleVoiceDeps): void {
  if (deps.listening) {
    deps.recognitionRef.current?.stop();
    return;
  }
  ensureWebSpeechAsrRegistered();
  const provider = getActiveAsr();
  if (provider) {
    let finalText = "";
    const stop = provider.listen("zh-CN", {
      onInterim: (interim: string) => {
        deps.updateText((prev) => {
          const base = finalText || prev;
          return interim ? base + interim : base;
        });
      },
      onFinal: (text: string) => {
        finalText += text;
        deps.updateText((prev) => (finalText ? finalText : prev));
      },
      onError: (reason: string) => {
        deps.setListening(false);
        const msg = reason === "not-allowed"
          ? localize("voice.permissionDenied", "Microphone permission not granted")
          : localize("voice.recognitionError", "Voice recognition error: {0}", reason);
        deps.onToast?.(msg);
      },
      onEnd: () => deps.setListening(false),
    });
    deps.recognitionRef.current = {
      lang: getNLSLanguage() === "en" ? "en-US" : getNLSLanguage(),
      interimResults: true,
      continuous: false,
      start: () => {},
      stop,
    } as VoiceRecognition;
    deps.setListening(true);
    return;
  }
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    deps.onToast?.(localize("voice.unsupported", "Voice input is unavailable in this environment (requires WebView2 or WKWebView)."));
    deps.onPlaceholder?.(localize("voice.placeholderRoute", "Voice Input"));
    return;
  }
  const rec = new Ctor();
  rec.lang = getNLSLanguage() === "en" ? "en-US" : getNLSLanguage();
  rec.interimResults = true;
  rec.continuous = false;
  let finalText = "";
  rec.onresult = (event: SpeechRecognitionEventLike) => {
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const r = event.results[i];
      if (r.isFinal) finalText += r[0].transcript;
      else interim += r[0].transcript;
    }
    deps.updateText((prev) => {
      const base = finalText || prev;
      return interim ? base + interim : base;
    });
  };
  rec.onerror = (e: SpeechRecognitionErrorEventLike) => {
    deps.setListening(false);
    const msg = e.error === "not-allowed"
      ? localize("voice.permissionDenied", "Microphone permission not granted")
      : localize("voice.recognitionError", "Voice recognition error: {0}", e.error);
    deps.onToast?.(msg);
  };
  rec.onend = () => deps.setListening(false);
  deps.recognitionRef.current = rec;
  try {
    rec.start();
    deps.setListening(true);
  } catch {
    deps.onToast?.(localize("voice.startFailed", "Unable to start voice recognition"));
  }
}
