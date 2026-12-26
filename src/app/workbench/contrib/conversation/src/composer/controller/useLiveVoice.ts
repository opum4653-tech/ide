/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";
import type { LiveVoiceProvider } from "@app/contract/ninsorAgentClient";
import {
  LiveVoiceClient,
  type LiveVoiceSessionStatus,
  type LiveVoiceToolStatus,
  type LiveVoiceTranscriptEntry,
} from "./liveVoiceClient";

export interface UseLiveVoiceOptions {
  provider?: LiveVoiceProvider;
  voiceName?: string;
  micDeviceId?: string;
  onToast?: (msg: string) => void;
}

export function useLiveVoice({ provider, voiceName, micDeviceId, onToast }: UseLiveVoiceOptions) {
  const clientRef = useRef<LiveVoiceClient | null>(null);
  const [active, setActive] = useState(false);
  const [status, setStatus] = useState<LiveVoiceSessionStatus>("idle");
  const [activeProvider, setActiveProvider] = useState<"gemini" | "openai" | undefined>(undefined);
  const [micMuted, setMicMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [transcripts, setTranscripts] = useState<LiveVoiceTranscriptEntry[]>([]);
  const [toolStatus, setToolStatus] = useState<LiveVoiceToolStatus | null>(null);

  useEffect(() => {
    if (!active) {
      setElapsedSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [active]);

  const stop = useCallback(async () => {
    const client = clientRef.current;
    clientRef.current = null;
    if (client) {
      await client.stop();
    }
    setActive(false);
    setStatus("idle");
    setActiveProvider(undefined);
    setMicMuted(false);
    setSpeakerMuted(false);
    setToolStatus(null);
  }, []);

  const start = useCallback(async () => {
    if (clientRef.current) {
      await stop();
      return;
    }
    setTranscripts([]);
    setToolStatus(null);
    setMicMuted(false);
    setSpeakerMuted(false);
    setElapsedSeconds(0);
    setActive(true);
    setStatus("connecting");

    const client = new LiveVoiceClient({
      onStatusChange: (nextStatus, resolvedProvider) => {
        setStatus(nextStatus);
        if (resolvedProvider) setActiveProvider(resolvedProvider);
        if (nextStatus === "ended" || nextStatus === "error") {
          setActive(false);
          clientRef.current = null;
        }
      },
      onTranscript: (role, text) => {
        setTranscripts((prev) => {
          const last = prev[prev.length - 1];
          if (last && last.role === role) {
            return [...prev.slice(0, -1), { ...last, text: last.text + text }];
          }
          return [...prev.slice(-15), { id: `${Date.now()}-${prev.length}`, role, text }];
        });
      },
      onToolStatus: (nextTool) => {
        setToolStatus(nextTool);
      },
      onError: (msg) => {
        onToast?.(msg);
      },
    });

    clientRef.current = client;
    await client.start({ provider, voiceName, micDeviceId });
  }, [micDeviceId, onToast, provider, stop, voiceName]);

  const toggleMicMute = useCallback(() => {
    setMicMuted((prev) => {
      const next = !prev;
      clientRef.current?.setMicMuted(next);
      return next;
    });
  }, []);

  const toggleSpeakerMute = useCallback(() => {
    setSpeakerMuted((prev) => {
      const next = !prev;
      clientRef.current?.setSpeakerMuted(next);
      return next;
    });
  }, []);

  useEffect(() => {
    return () => {
      void clientRef.current?.stop();
      clientRef.current = null;
    };
  }, []);

  return {
    active,
    status,
    activeProvider,
    micMuted,
    speakerMuted,
    elapsedSeconds,
    transcripts,
    toolStatus,
    toggleLiveVoice: start,
    stopLiveVoice: stop,
    toggleMicMute,
    toggleSpeakerMute,
  };
}
