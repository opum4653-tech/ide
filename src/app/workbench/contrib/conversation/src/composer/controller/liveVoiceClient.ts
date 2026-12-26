/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { invoke, listen } from "@app/platform/electronApi";
import type { LiveVoiceProvider } from "@app/contract/ninsorAgentClient";

export type LiveVoiceSessionStatus = "idle" | "connecting" | "connected" | "error" | "ended";

export interface LiveVoiceTranscriptEntry {
  id: string;
  role: "user" | "assistant";
  text: string;
}

export interface LiveVoiceToolStatus {
  status: "running" | "done";
  instruction: string;
}

export interface LiveVoiceEventPayload {
  type: "status" | "audio" | "transcript" | "interrupted" | "turn_complete" | "tool_status" | "error";
  status?: "connecting" | "connected" | "ended" | "running" | "done";
  provider?: "gemini" | "openai";
  data?: string;
  mimeType?: string;
  role?: "user" | "assistant";
  text?: string;
  instruction?: string;
  message?: string;
}

export interface LiveVoiceClientCallbacks {
  onStatusChange?: (status: LiveVoiceSessionStatus, provider?: "gemini" | "openai") => void;
  onTranscript?: (role: "user" | "assistant", text: string) => void;
  onToolStatus?: (tool: LiveVoiceToolStatus | null) => void;
  onError?: (message: string) => void;
}

const INPUT_SAMPLE_RATE = 16000;
const OUTPUT_SAMPLE_RATE = 24000;

const PCM_WORKLET_CODE = `
class Pcm16CaptureProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0] || input[0].length === 0) return true;
    const channel = input[0];
    const pcm16 = new Int16Array(channel.length);
    for (let i = 0; i < channel.length; i++) {
      const s = Math.max(-1, Math.min(1, channel[i]));
      pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    this.port.postMessage(pcm16.buffer, [pcm16.buffer]);
    return true;
  }
}
registerProcessor("ninide-pcm16-capture", Pcm16CaptureProcessor);
`;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToInt16Array(base64: string): Int16Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
}

function float32ToPcm16Buffer(channel: Float32Array): ArrayBuffer {
  const pcm16 = new Int16Array(channel.length);
  for (let i = 0; i < channel.length; i++) {
    const s = Math.max(-1, Math.min(1, channel[i]));
    pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return pcm16.buffer;
}

export class LiveVoiceClient {
  private micMuted = false;
  private speakerMuted = false;
  private running = false;
  private unlisten: (() => void) | null = null;
  private mediaStream: MediaStream | null = null;
  private captureContext: AudioContext | null = null;
  private playbackContext: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private scriptNode: ScriptProcessorNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextPlaybackTime = 0;
  private callbacks: LiveVoiceClientCallbacks;

  constructor(callbacks: LiveVoiceClientCallbacks) {
    this.callbacks = callbacks;
  }

  setMicMuted(muted: boolean): void {
    this.micMuted = muted;
  }

  setSpeakerMuted(muted: boolean): void {
    this.speakerMuted = muted;
    if (muted) {
      this.interruptPlayback();
    }
  }

  interruptPlayback(): void {
    for (const node of this.activeSources) {
      try {
        node.stop();
      } catch {
        // ignore already-stopped nodes
      }
      try {
        node.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeSources.clear();
    if (this.playbackContext) {
      this.nextPlaybackTime = this.playbackContext.currentTime;
    } else {
      this.nextPlaybackTime = 0;
    }
  }

  private enqueueOutputAudio(base64Pcm16: string, mimeType?: string): void {
    if (this.speakerMuted || !this.running) return;
    const rateMatch = mimeType?.match(/rate=(\d+)/i);
    const sampleRate = rateMatch ? Math.max(8000, Math.min(48000, Number(rateMatch[1]))) : OUTPUT_SAMPLE_RATE;

    if (!this.playbackContext) {
      this.playbackContext = new AudioContext({ sampleRate });
      this.nextPlaybackTime = this.playbackContext.currentTime;
    }

    const ctx = this.playbackContext;
    if (ctx.state === "suspended") {
      void ctx.resume();
    }

    const pcm16 = base64ToInt16Array(base64Pcm16);
    if (pcm16.length === 0) return;

    const audioBuffer = ctx.createBuffer(1, pcm16.length, sampleRate);
    const floatData = audioBuffer.getChannelData(0);
    for (let i = 0; i < pcm16.length; i++) {
      floatData[i] = pcm16[i] / 0x8000;
    }

    const src = ctx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(ctx.destination);

    const startAt = Math.max(ctx.currentTime, this.nextPlaybackTime);
    this.nextPlaybackTime = startAt + audioBuffer.duration;
    this.activeSources.add(src);
    src.onended = () => {
      this.activeSources.delete(src);
    };
    src.start(startAt);
  }

  private sendPcmChunk(buffer: ArrayBuffer): void {
    if (!this.running || this.micMuted) return;
    const data = arrayBufferToBase64(buffer);
    void invoke("voice:live-audio", { data }).catch(() => undefined);
  }

  private async startMicCapture(micDeviceId?: string): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Microphone capture is not available in this environment.");
    }

    const audioConstraints: MediaTrackConstraints = {
      channelCount: 1,
      sampleRate: INPUT_SAMPLE_RATE,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      ...(micDeviceId && micDeviceId !== "default" ? { deviceId: { exact: micDeviceId } } : {}),
    };

    this.mediaStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
    this.captureContext = new AudioContext({ sampleRate: INPUT_SAMPLE_RATE });
    if (this.captureContext.state === "suspended") {
      await this.captureContext.resume();
    }

    this.sourceNode = this.captureContext.createMediaStreamSource(this.mediaStream);

    if (typeof AudioWorkletNode !== "undefined" && this.captureContext.audioWorklet) {
      const blob = new Blob([PCM_WORKLET_CODE], { type: "application/javascript" });
      const workletUrl = URL.createObjectURL(blob);
      try {
        await this.captureContext.audioWorklet.addModule(workletUrl);
      } finally {
        URL.revokeObjectURL(workletUrl);
      }
      const worklet = new AudioWorkletNode(this.captureContext, "ninide-pcm16-capture");
      worklet.port.onmessage = (ev: MessageEvent<ArrayBuffer>) => {
        this.sendPcmChunk(ev.data);
      };
      this.sourceNode.connect(worklet);
      this.workletNode = worklet;
      return;
    }

    const scriptNode = this.captureContext.createScriptProcessor(2048, 1, 1);
    scriptNode.onaudioprocess = (ev) => {
      const channel = ev.inputBuffer.getChannelData(0);
      this.sendPcmChunk(float32ToPcm16Buffer(channel));
    };
    this.sourceNode.connect(scriptNode);
    scriptNode.connect(this.captureContext.destination);
    this.scriptNode = scriptNode;
  }

  async start(opts: { provider?: LiveVoiceProvider; voiceName?: string; micDeviceId?: string }): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.callbacks.onStatusChange?.("connecting");

    this.unlisten = await listen<LiveVoiceEventPayload>("voice://live-event", (event) => {
      const payload = event.payload;
      if (!payload) return;
      if (payload.type === "status") {
        if (payload.status === "connected") {
          this.callbacks.onStatusChange?.("connected", payload.provider);
        } else if (payload.status === "ended") {
          this.callbacks.onStatusChange?.("ended");
          void this.stop(true);
        }
      } else if (payload.type === "audio" && payload.data) {
        this.enqueueOutputAudio(payload.data, payload.mimeType);
      } else if (payload.type === "interrupted") {
        this.interruptPlayback();
      } else if (payload.type === "transcript" && payload.role && payload.text) {
        this.callbacks.onTranscript?.(payload.role, payload.text);
      } else if (
        payload.type === "tool_status" &&
        (payload.status === "running" || payload.status === "done") &&
        payload.instruction
      ) {
        this.callbacks.onToolStatus?.({ status: payload.status, instruction: payload.instruction });
        if (payload.status === "done") {
          setTimeout(() => this.callbacks.onToolStatus?.(null), 2000);
        }
      } else if (payload.type === "error" && payload.message) {
        this.callbacks.onError?.(payload.message);
        this.callbacks.onStatusChange?.("error");
      }
    });

    try {
      await this.startMicCapture(opts.micDeviceId);
      const res = (await invoke("voice:live-start", {
        provider: opts.provider ?? "auto",
        voiceName: opts.voiceName,
      })) as { ok?: boolean; provider?: "gemini" | "openai" } | undefined;
      if (res?.provider) {
        this.callbacks.onStatusChange?.("connected", res.provider);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.callbacks.onError?.(message);
      this.callbacks.onStatusChange?.("error");
      await this.stop(false);
    }
  }

  async stop(skipIpcStop = false): Promise<void> {
    if (!this.running && !this.unlisten && !this.mediaStream) return;
    this.running = false;

    this.interruptPlayback();

    if (this.unlisten) {
      try {
        this.unlisten();
      } catch {
        // ignore
      }
      this.unlisten = null;
    }

    if (this.workletNode) {
      try {
        this.workletNode.port.onmessage = null;
        this.workletNode.disconnect();
      } catch {
        // ignore
      }
      this.workletNode = null;
    }

    if (this.scriptNode) {
      try {
        this.scriptNode.onaudioprocess = null;
        this.scriptNode.disconnect();
      } catch {
        // ignore
      }
      this.scriptNode = null;
    }

    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }

    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      this.mediaStream = null;
    }

    if (this.captureContext) {
      try {
        await this.captureContext.close();
      } catch {
        // ignore
      }
      this.captureContext = null;
    }

    if (this.playbackContext) {
      try {
        await this.playbackContext.close();
      } catch {
        // ignore
      }
      this.playbackContext = null;
    }

    if (!skipIpcStop) {
      await invoke("voice:live-stop").catch(() => undefined);
    }
  }
}
