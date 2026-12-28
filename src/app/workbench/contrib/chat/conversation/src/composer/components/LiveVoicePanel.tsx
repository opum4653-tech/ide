/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Mic, MicOff, Volume2, VolumeX, X, AudioLines } from "lucide-react";
import { product } from "@app/product";
import type {
  LiveVoiceSessionStatus,
  LiveVoiceToolStatus,
  LiveVoiceTranscriptEntry,
} from "../controller/liveVoiceClient";
import styles from "./LiveVoicePanel.module.css";

export interface LiveVoicePanelProps {
  status: LiveVoiceSessionStatus;
  provider?: "gemini" | "openai";
  elapsedSeconds: number;
  micMuted: boolean;
  speakerMuted: boolean;
  transcripts: LiveVoiceTranscriptEntry[];
  toolStatus: LiveVoiceToolStatus | null;
  onToggleMicMute: () => void;
  onToggleSpeakerMute: () => void;
  onEnd: () => void;
}

function formatElapsed(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function LiveVoicePanel({
  status,
  provider,
  elapsedSeconds,
  micMuted,
  speakerMuted,
  transcripts,
  toolStatus,
  onToggleMicMute,
  onToggleSpeakerMute,
  onEnd,
}: LiveVoicePanelProps) {
  const recent = transcripts.slice(-3);
  return (
    <div
      className={`${styles.panel} wb-live-voice-dock`}
      role="region"
      aria-label="Live Voice Session"
      data-testid="live-voice-dock"
    >
      <div className={styles.header}>
        <div className={styles.titleGroup}>
          <AudioLines size={14} strokeWidth={1.85} aria-hidden="true" />
          <span className={styles.title}>{product.nameShort} Live</span>
          <span className={styles.timer}>{formatElapsed(elapsedSeconds)}</span>
          {provider && (
            <span className={styles.providerBadge}>
              {provider === "gemini" ? "Gemini Live" : "OpenAI Realtime"}
            </span>
          )}
        </div>
        <div className={styles.controls}>
          <button
            type="button"
            className={`${styles.iconBtn} ${micMuted ? styles.iconBtnMuted : ""}`}
            onClick={onToggleMicMute}
            aria-label={micMuted ? "Unmute microphone" : "Mute microphone"}
            title={micMuted ? "Unmute microphone" : "Mute microphone"}
          >
            {micMuted ? <MicOff size={14} strokeWidth={1.8} /> : <Mic size={14} strokeWidth={1.8} />}
          </button>
          <button
            type="button"
            className={`${styles.iconBtn} ${speakerMuted ? styles.iconBtnMuted : ""}`}
            onClick={onToggleSpeakerMute}
            aria-label={speakerMuted ? "Unmute speaker" : "Mute speaker"}
            title={speakerMuted ? "Unmute speaker" : "Mute speaker"}
          >
            {speakerMuted ? <VolumeX size={14} strokeWidth={1.8} /> : <Volume2 size={14} strokeWidth={1.8} />}
          </button>
          <button
            type="button"
            className={`${styles.iconBtn} ${styles.iconBtnEnd}`}
            onClick={onEnd}
            aria-label="End Live Voice"
            title="End Live Voice"
          >
            <X size={14} strokeWidth={1.8} />
          </button>
        </div>
      </div>

      <div className={styles.body}>
        {toolStatus && (
          <div className={styles.toolStatus}>
            {toolStatus.status === "running"
              ? `Running agent task: ${toolStatus.instruction}`
              : `Dispatched: ${toolStatus.instruction}`}
          </div>
        )}
        {recent.length === 0 ? (
          <div className={styles.statusHint}>
            {status === "connecting" ? "Connecting to Live Voice..." : "Listening. Ask anything."}
          </div>
        ) : (
          recent.map((entry) => (
            <div key={entry.id} className={styles.transcriptLine}>
              <span className={styles.transcriptRole}>
                {entry.role === "user" ? "You:" : `${product.nameShort}:`}
              </span>
              <span>{entry.text}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
