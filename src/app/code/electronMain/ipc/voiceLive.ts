/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from "node:path";
import { app, type BrowserWindow } from "electron";
import { GoogleGenAI, Modality, Type, type Session } from "@google/genai";
import { readStoredCredential } from "@earendil-works/pi-coding-agent";
import OpenAI from "openai";
import { OpenAIRealtimeWS } from "openai/realtime/ws";
import { agentHome } from "@app/storage";
import { agentHost, ensureAgentHostLoaded } from "./agent/agentHostProxy";
import { confirmDangerousAction } from "./nativeConfirm";
import { wrapIpcHandler } from "./wrap";

const MAX_LIVE_AUDIO_CHUNK_CHARS = 1_048_576;

export type LiveVoiceRequestedProvider = "auto" | "gemini" | "openai";
export type LiveVoiceActiveProvider = "gemini" | "openai";

export interface LiveVoiceStartArgs {
  provider?: LiveVoiceRequestedProvider;
  voiceName?: string;
}

export interface LiveVoiceResolvedKey {
  provider: LiveVoiceActiveProvider;
  apiKey: string;
}

export type LiveVoiceKeyReader = (providerId: string) => Promise<string | undefined>;

// GA model IDs; override with env when the provider publishes a new model.
const GEMINI_LIVE_MODEL = process.env.NINIDE_LIVE_GEMINI_MODEL?.trim() || "gemini-2.0-flash-live-001";
const OPENAI_REALTIME_MODEL = process.env.NINIDE_LIVE_OPENAI_MODEL?.trim() || "gpt-realtime";

const LIVE_SYSTEM_INSTRUCTION =
  "You are NinIDE Live Voice Assistant. Speak naturally and concisely with the user. " +
  "When the user asks you to inspect files, edit code, run terminal commands, or execute any workspace task, " +
  "call the run_agent_task tool immediately with a clear instruction, then summarize the task result verbally.";

interface ActiveLiveSession {
  provider: LiveVoiceActiveProvider;
  sendAudio: (base64Pcm16: string) => void;
  close: () => void;
}

let activeLiveSession: ActiveLiveSession | null = null;

function extractCredentialSecret(cred: unknown): string | undefined {
  if (!cred || typeof cred !== "object") return undefined;
  const record = cred as Record<string, unknown>;
  if (typeof record.key === "string" && record.key.trim()) return record.key.trim();
  if (typeof record.access === "string" && record.access.trim()) return record.access.trim();
  if (typeof record.apiKey === "string" && record.apiKey.trim()) return record.apiKey.trim();
  return undefined;
}

export async function readLiveVoiceKeyFromAuth(providerId: string): Promise<string | undefined> {
  const cred = readStoredCredential(providerId, join(agentHome(), "auth.json"));
  return extractCredentialSecret(cred);
}

export async function resolveLiveVoiceProviderKey(
  requested: LiveVoiceRequestedProvider = "auto",
  readKey: LiveVoiceKeyReader = readLiveVoiceKeyFromAuth,
  env: Record<string, string | undefined> = process.env
): Promise<LiveVoiceResolvedKey> {
  const readGemini = async () =>
    (await readKey("google")) ??
    (await readKey("gemini")) ??
    env.GEMINI_API_KEY?.trim() ??
    env.GOOGLE_API_KEY?.trim();

  const readOpenAi = async () =>
    (await readKey("openai")) ?? env.OPENAI_API_KEY?.trim();

  if (requested === "gemini") {
    const apiKey = await readGemini();
    if (!apiKey) {
      throw new Error("Google/Gemini API key is not configured. Open Settings -> Models to add your Gemini API key.");
    }
    return { provider: "gemini", apiKey };
  }

  if (requested === "openai") {
    const apiKey = await readOpenAi();
    if (!apiKey) {
      throw new Error("OpenAI API key is not configured. Open Settings -> Models to add your OpenAI API key.");
    }
    return { provider: "openai", apiKey };
  }

  const geminiKey = await readGemini();
  if (geminiKey) return { provider: "gemini", apiKey: geminiKey };

  const openaiKey = await readOpenAi();
  if (openaiKey) return { provider: "openai", apiKey: openaiKey };

  throw new Error(
    "No Gemini or OpenAI API key found for Live Voice. Configure a Gemini or OpenAI key in Settings -> Models."
  );
}

function emitLiveEvent(
  getWindow: () => BrowserWindow | null,
  payload: Record<string, unknown>
): void {
  const win = getWindow();
  if (!win || win.isDestroyed()) return;
  win.webContents.send("voice://live-event", payload);
}

async function executeRunAgentTask(
  instruction: string,
  getWindow: () => BrowserWindow | null
): Promise<string> {
  const trimmed = instruction.trim();
  if (!trimmed) return "No instruction provided.";
  await confirmDangerousAction({
    window: getWindow(),
    title: "Run Voice Agent Task",
    message: "Live Voice requests to dispatch a task to the workspace agent.",
    detail: trimmed.slice(0, 600),
    confirmLabel: "Run Task",
  });
  emitLiveEvent(getWindow, { type: "tool_status", status: "running", instruction: trimmed });
  await ensureAgentHostLoaded();
  await agentHost.prompt(trimmed);
  emitLiveEvent(getWindow, { type: "tool_status", status: "done", instruction: trimmed });
  return `Dispatched task to IDE agent: ${trimmed}`;
}

function stopCurrentSession(getWindow?: () => BrowserWindow | null): void {
  if (!activeLiveSession) return;
  const session = activeLiveSession;
  activeLiveSession = null;
  try {
    session.close();
  } catch {
    // ignore close errors during teardown
  }
  if (getWindow) {
    emitLiveEvent(getWindow, { type: "status", status: "ended" });
  }
}

async function startGeminiLiveSession(
  apiKey: string,
  voiceName: string | undefined,
  getWindow: () => BrowserWindow | null
): Promise<ActiveLiveSession> {
  const ai = new GoogleGenAI({ apiKey });
  let closed = false;
  let liveSession: Session | null = null;

  liveSession = await ai.live.connect({
    model: GEMINI_LIVE_MODEL,
    config: {
      responseModalities: [Modality.AUDIO],
      systemInstruction: LIVE_SYSTEM_INSTRUCTION,
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      ...(voiceName && voiceName.trim()
        ? {
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: voiceName.trim() },
              },
            },
          }
        : {}),
      tools: [
        {
          functionDeclarations: [
            {
              name: "run_agent_task",
              description: "Execute a coding, file inspection, or terminal task in the NinIDE workspace agent.",
              parameters: {
                type: Type.OBJECT,
                properties: {
                  instruction: {
                    type: Type.STRING,
                    description: "Exact instruction for the workspace agent to perform.",
                  },
                },
                required: ["instruction"],
              },
            },
          ],
        },
      ],
    },
    callbacks: {
      onopen: () => {
        if (!closed) {
          emitLiveEvent(getWindow, { type: "status", status: "connected", provider: "gemini" });
        }
      },
      onmessage: async (message) => {
        if (closed) return;
        const sc = message.serverContent;
        if (sc?.interrupted) {
          emitLiveEvent(getWindow, { type: "interrupted" });
        }
        if (sc?.inputTranscription?.text) {
          emitLiveEvent(getWindow, { type: "transcript", role: "user", text: sc.inputTranscription.text });
        }
        if (sc?.outputTranscription?.text) {
          emitLiveEvent(getWindow, { type: "transcript", role: "assistant", text: sc.outputTranscription.text });
        }
        const parts = sc?.modelTurn?.parts ?? [];
        for (const part of parts) {
          if (part.inlineData?.data && part.inlineData.mimeType?.startsWith("audio/")) {
            emitLiveEvent(getWindow, {
              type: "audio",
              data: part.inlineData.data,
              mimeType: part.inlineData.mimeType,
            });
          }
        }
        if (sc?.turnComplete) {
          emitLiveEvent(getWindow, { type: "turn_complete" });
        }
        const calls = message.toolCall?.functionCalls ?? [];
        if (calls.length > 0 && liveSession) {
          const functionResponses = [];
          for (const call of calls) {
            if (call.name === "run_agent_task") {
              const args = (call.args ?? {}) as Record<string, unknown>;
              const instruction = typeof args.instruction === "string" ? args.instruction : "";
              try {
                const output = await executeRunAgentTask(instruction, getWindow);
                functionResponses.push({ id: call.id, name: call.name, response: { output } });
              } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                functionResponses.push({ id: call.id, name: call.name, response: { error: msg } });
              }
            }
          }
          if (functionResponses.length > 0 && !closed) {
            liveSession.sendToolResponse({ functionResponses });
          }
        }
      },
      onerror: (err) => {
        if (!closed) {
          emitLiveEvent(getWindow, { type: "error", message: err.message || "Gemini Live connection error" });
        }
      },
      onclose: () => {
        if (!closed) {
          closed = true;
          activeLiveSession = null;
          emitLiveEvent(getWindow, { type: "status", status: "ended" });
        }
      },
    },
  });

  return {
    provider: "gemini",
    sendAudio: (base64Pcm16) => {
      if (closed || !liveSession) return;
      liveSession.sendRealtimeInput({
        audio: { data: base64Pcm16, mimeType: "audio/pcm;rate=16000" },
      });
    },
    close: () => {
      if (closed) return;
      closed = true;
      try {
        liveSession?.close();
      } catch {
        // ignore
      }
      liveSession = null;
    },
  };
}

const WS_OPEN_STATE = 1;

async function startOpenAiRealtimeSession(
  apiKey: string,
  voiceName: string | undefined,
  getWindow: () => BrowserWindow | null
): Promise<ActiveLiveSession> {
  return new Promise<ActiveLiveSession>((resolve, reject) => {
    let settled = false;
    let closed = false;
    const client = new OpenAI({ apiKey });
    const rt = new OpenAIRealtimeWS({ model: OPENAI_REALTIME_MODEL }, client);

    const controller: ActiveLiveSession = {
      provider: "openai",
      sendAudio: (base64Pcm16) => {
        if (closed || rt.socket.readyState !== WS_OPEN_STATE) return;
        rt.send({ type: "input_audio_buffer.append", audio: base64Pcm16 });
      },
      close: () => {
        if (closed) return;
        closed = true;
        try {
          rt.close();
        } catch {
          // ignore
        }
      },
    };

    rt.socket.once("open", () => {
      if (closed) return;
      rt.send({
        type: "session.update",
        session: {
          type: "realtime",
          output_modalities: ["audio", "text"],
          instructions: LIVE_SYSTEM_INSTRUCTION,
          audio: {
            input: {
              format: { type: "audio/pcm", rate: 24000 },
              transcription: { model: "whisper-1" },
              turn_detection: { type: "server_vad" },
            },
            output: {
              format: { type: "audio/pcm", rate: 24000 },
              voice: voiceName?.trim() || "alloy",
            },
          },
          tools: [
            {
              type: "function",
              name: "run_agent_task",
              description: "Execute a coding, file inspection, or terminal task in the NinIDE workspace agent.",
              parameters: {
                type: "object",
                properties: {
                  instruction: { type: "string" },
                },
                required: ["instruction"],
              },
            },
          ],
        },
      } as never);
      emitLiveEvent(getWindow, { type: "status", status: "connected", provider: "openai" });
      if (!settled) {
        settled = true;
        resolve(controller);
      }
    });

    rt.on("event", (rawEvent) => {
      if (closed) return;
      const event = rawEvent as unknown as Record<string, unknown>;
      const eventType = event.type;
      if (eventType === "input_audio_buffer.speech_started") {
        emitLiveEvent(getWindow, { type: "interrupted" });
      } else if (
        (eventType === "response.audio.delta" || eventType === "response.output_audio.delta") &&
        typeof event.delta === "string"
      ) {
        emitLiveEvent(getWindow, { type: "audio", data: event.delta, mimeType: "audio/pcm;rate=24000" });
      } else if (
        (eventType === "response.audio_transcript.delta" || eventType === "response.output_audio_transcript.delta") &&
        typeof event.delta === "string"
      ) {
        emitLiveEvent(getWindow, { type: "transcript", role: "assistant", text: event.delta });
      } else if (
        eventType === "conversation.item.input_audio_transcription.completed" &&
        typeof event.transcript === "string"
      ) {
        emitLiveEvent(getWindow, { type: "transcript", role: "user", text: event.transcript });
      } else if (eventType === "response.done") {
        emitLiveEvent(getWindow, { type: "turn_complete" });
      } else if (eventType === "response.function_call_arguments.done" && event.name === "run_agent_task") {
        const callId = typeof event.call_id === "string" ? event.call_id : "";
        let instruction = "";
        try {
          const parsed = JSON.parse(String(event.arguments ?? "{}")) as Record<string, unknown>;
          if (typeof parsed.instruction === "string") instruction = parsed.instruction;
        } catch {
          instruction = "";
        }
        void executeRunAgentTask(instruction, getWindow)
          .then((output) => {
            rt.send({
              type: "conversation.item.create",
              item: { type: "function_call_output", call_id: callId, output },
            });
          })
          .catch((err) => {
            const msg = err instanceof Error ? err.message : String(err);
            rt.send({
              type: "conversation.item.create",
              item: { type: "function_call_output", call_id: callId, output: `Error: ${msg}` },
            });
          })
          .finally(() => {
            if (!closed) rt.send({ type: "response.create" });
          });
      }
    });

    rt.on("error", (err) => {
      const msg = err instanceof Error ? err.message : String(err);
      if (!settled) {
        settled = true;
        reject(err instanceof Error ? err : new Error(msg));
      } else if (!closed) {
        emitLiveEvent(getWindow, { type: "error", message: msg });
      }
    });

    rt.socket.on("error", (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      if (!settled) {
        settled = true;
        reject(err instanceof Error ? err : new Error(msg));
      } else if (!closed) {
        emitLiveEvent(getWindow, { type: "error", message: msg });
      }
    });

    rt.socket.on("close", () => {
      if (!closed) {
        closed = true;
        activeLiveSession = null;
        emitLiveEvent(getWindow, { type: "status", status: "ended" });
      }
    });
  });
}

export function registerVoiceLiveIpc(getWindow: () => BrowserWindow | null): void {
  app.once("before-quit", () => stopCurrentSession());

  wrapIpcHandler("voice:live-start", async (_event, args?: LiveVoiceStartArgs) => {
    stopCurrentSession();
    const resolved = await resolveLiveVoiceProviderKey(args?.provider ?? "auto");
    emitLiveEvent(getWindow, { type: "status", status: "connecting", provider: resolved.provider });
    activeLiveSession =
      resolved.provider === "gemini"
        ? await startGeminiLiveSession(resolved.apiKey, args?.voiceName, getWindow)
        : await startOpenAiRealtimeSession(resolved.apiKey, args?.voiceName, getWindow);
    return { ok: true, provider: resolved.provider };
  });

  wrapIpcHandler("voice:live-audio", async (_event, args?: { data?: string }) => {
    if (
      !activeLiveSession ||
      typeof args?.data !== "string" ||
      !args.data ||
      args.data.length > MAX_LIVE_AUDIO_CHUNK_CHARS
    ) {
      return { ok: false };
    }
    activeLiveSession.sendAudio(args.data);
    return { ok: true };
  });

  wrapIpcHandler("voice:live-stop", async () => {
    stopCurrentSession(getWindow);
    return { ok: true };
  });
}
