/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { Plus, RefreshCw, Volume2, X } from "lucide-react";
import { Button, Select } from "@app/ui-primitives";
import { product } from "@app/product";
import {
  playStatusChime,
  speakAssistantReply,
  type ChimeEventKind,
} from "@app/ui-conversation";
import {
  agentRuntimeConfigUpdate,
  useAgentRuntimeConfig,
  type AgentRuntimeConfigPatch,
} from "@app/ui-contract/pi-client";
import { setToast } from "@app/ui-state/toast-store";

interface DeviceOption {
  id: string;
  label: string;
}

const LANGUAGE_OPTIONS = [
  { value: "auto", label: "Auto-detect" },
  { value: "en-US", label: "English (US)" },
  { value: "en-GB", label: "English (UK)" },
  { value: "bn-BD", label: "Bengali (bn-BD)" },
  { value: "hi-IN", label: "Hindi (hi-IN)" },
  { value: "zh-CN", label: "Chinese Simplified (zh-CN)" },
  { value: "ja-JP", label: "Japanese (ja-JP)" },
  { value: "es-ES", label: "Spanish (es-ES)" },
  { value: "fr-FR", label: "French (fr-FR)" },
  { value: "de-DE", label: "German (de-DE)" },
];

export function VoiceSettingsPage() {
  const config = useAgentRuntimeConfig();
  const [voices, setVoices] = useState<string[]>([]);
  const [mics, setMics] = useState<DeviceOption[]>([]);
  const [newKeyword, setNewKeyword] = useState("");

  const refreshDevicesAndVoices = () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      const list = window.speechSynthesis
        .getVoices()
        .map((v) => v.name)
        .filter(Boolean);
      setVoices([...new Set(list)]);
    }
    if (typeof navigator !== "undefined" && navigator.mediaDevices?.enumerateDevices) {
      void navigator.mediaDevices
        .enumerateDevices()
        .then((devices) => {
          const audioInputs = devices
            .filter((d) => d.kind === "audioinput")
            .map((d, i) => ({
              id: d.deviceId || `mic-${i}`,
              label: d.label || `Microphone ${i + 1}`,
            }));
          setMics(audioInputs);
        })
        .catch(() => undefined);
    }
  };

  useEffect(() => {
    refreshDevicesAndVoices();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.addEventListener?.("voiceschanged", refreshDevicesAndVoices);
      return () => {
        window.speechSynthesis.removeEventListener?.("voiceschanged", refreshDevicesAndVoices);
      };
    }
    return undefined;
  }, []);

  const update = (patch: AgentRuntimeConfigPatch) => {
    void agentRuntimeConfigUpdate(patch).catch((err) => {
      setToast(err instanceof Error ? err.message : "Failed to update Voice setting");
    });
  };

  const addKeyword = () => {
    const trimmed = newKeyword.trim().toLowerCase();
    if (!trimmed) return;
    if (!config.voiceSubmitKeywords.includes(trimmed)) {
      update({ voiceSubmitKeywords: [...config.voiceSubmitKeywords, trimmed] });
    }
    setNewKeyword("");
  };

  const chimeRows: ReadonlyArray<{
    kind: ChimeEventKind;
    key: "chimeTaskSent" | "chimeResultArrives" | "chimeNeedsDecision" | "chimeError";
    title: string;
    desc: string;
  }> = [
    { kind: "taskSent", key: "chimeTaskSent", title: "Task Sent", desc: "Plays when a prompt or task is sent." },
    { kind: "resultArrives", key: "chimeResultArrives", title: "Result Arrives", desc: "Plays when a final result arrives after streaming." },
    { kind: "needsDecision", key: "chimeNeedsDecision", title: "Needs Decision", desc: "Plays when the agent pauses for permission or confirmation." },
    { kind: "error", key: "chimeError", title: "Error", desc: "Plays when a tool or turn error occurs." },
  ];

  return (
    <div className="settings-section" data-testid="settings-page-voice">
      <h2 className="settings-section__title">Voice</h2>

      <h3 className="settings-group-heading">Voice Input & Speech</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Voice chat</div>
            <div className="settings-group__desc">
              Talk with your agents out loud. Turn this off to hide voice dictation in the composer.
            </div>
          </div>
          <div className="settings-group__control">
            <button
              type="button"
              role="switch"
              aria-checked={config.voiceChatEnabled}
              aria-label="Voice chat"
              className={"settings-switch" + (config.voiceChatEnabled ? " settings-switch--on" : "")}
              onClick={() => update({ voiceChatEnabled: !config.voiceChatEnabled })}
            >
              <span className="settings-switch__thumb" />
            </button>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Live Voice Mode</div>
            <div className="settings-group__desc">Enable bidirectional real-time voice conversation with agent task execution</div>
          </div>
          <div className="settings-group__control">
            <button
              type="button"
              role="switch"
              aria-checked={config.liveVoiceEnabled}
              aria-label="Live Voice Mode"
              className={"settings-switch" + (config.liveVoiceEnabled ? " settings-switch--on" : "")}
              onClick={() => update({ liveVoiceEnabled: !config.liveVoiceEnabled })}
            >
              <span className="settings-switch__thumb" />
            </button>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Live Voice Provider</div>
            <div className="settings-group__desc">Official realtime voice SDK used for bidirectional sessions</div>
          </div>
          <div className="settings-group__control">
            <Select
              aria-label="Live Voice Provider"
              className="settings-select"
              value={config.liveVoiceProvider}
              onValueChange={(val) => update({ liveVoiceProvider: val as AgentRuntimeConfigPatch["liveVoiceProvider"] })}
            >
              <option value="auto">Auto (Active Key)</option>
              <option value="gemini">Gemini Live API</option>
              <option value="openai">OpenAI Realtime API</option>
            </Select>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Agent Voice</div>
            <div className="settings-group__desc">Default voice for read-aloud replies. Click preview to test.</div>
          </div>
          <div className="settings-group__control settings-group__control--inline">
            <Select
              aria-label="Agent Voice"
              className="settings-select"
              value={config.voiceName || "__system__"}
              onValueChange={(val) => {
                const nextName = val === "__system__" ? "" : val;
                update({ voiceName: nextName });
                speakAssistantReply(`${product.nameShort} voice engine ready.`, { ...config, voiceName: nextName }, { force: true });
              }}
            >
              <option value="__system__">System Default</option>
              {voices.map((v) => (
                <option key={v} value={v}>{v}</option>
              ))}
            </Select>
            <button
              type="button"
              className="settings-icon-btn"
              title="Play sample voice"
              onClick={() => speakAssistantReply(`${product.nameShort} voice sample preview.`, config, { force: true })}
            >
              <Volume2 size={13} />
            </button>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Speed</div>
            <div className="settings-group__desc">How quickly the voice speaks responses</div>
          </div>
          <div className="settings-group__control">
            <Select
              aria-label="Speech Speed"
              className="settings-select"
              value={String(config.voiceSpeed)}
              onValueChange={(val) => update({ voiceSpeed: Number(val) || 1 })}
            >
              <option value="0.75">0.75x</option>
              <option value="1">1x</option>
              <option value="1.25">1.25x</option>
              <option value="1.5">1.5x</option>
              <option value="1.75">1.75x</option>
              <option value="2">2x</option>
            </Select>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Language</div>
            <div className="settings-group__desc">Language used for speech recognition and voice chats</div>
          </div>
          <div className="settings-group__control">
            <Select
              aria-label="Voice Language"
              className="settings-select"
              value={config.voiceLanguage}
              onValueChange={(val) => update({ voiceLanguage: val })}
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </Select>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Microphone</div>
            <div className="settings-group__desc">Microphone hardware input used for dictation</div>
          </div>
          <div className="settings-group__control settings-group__control--inline">
            <Select
              aria-label="Microphone"
              className="settings-select"
              value={config.voiceMicDeviceId}
              onValueChange={(val) => update({ voiceMicDeviceId: val })}
            >
              <option value="default">System Default</option>
              {mics.map((m) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </Select>
            <button type="button" className="settings-icon-btn" title="Refresh audio devices" onClick={refreshDevicesAndVoices}>
              <RefreshCw size={12} />
            </button>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Submit Keywords</div>
            <div className="settings-group__desc">Spoken trailing words that automatically send your dictated prompt</div>
          </div>
          <div className="settings-group__control settings-group__control--inline">
            <input
              type="text"
              className="settings-input"
              value={newKeyword}
              onChange={(e) => setNewKeyword(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") addKeyword(); }}
              placeholder="e.g. send now"
            />
            <Button size="sm" variant="secondary" leadingIcon={<Plus size={11} />} onClick={addKeyword}>
              Add
            </Button>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-pill-list" style={{ width: "100%" }}>
            {config.voiceSubmitKeywords.map((kw) => (
              <span key={kw} className="settings-pill">
                <span>{kw}</span>
                <button
                  type="button"
                  className="settings-pill__remove"
                  aria-label={`Remove keyword ${kw}`}
                  onClick={() =>
                    update({ voiceSubmitKeywords: config.voiceSubmitKeywords.filter((item) => item !== kw) })
                  }
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        </div>
      </div>

      <h3 className="settings-group-heading">Read Aloud</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Show Read-Aloud Speaker Button</div>
            <div className="settings-group__desc">Show the speaker icon on assistant replies to read responses aloud on click</div>
          </div>
          <div className="settings-group__control">
            <button
              type="button"
              role="switch"
              aria-checked={config.voiceChatEnabled}
              aria-label="Show Read-Aloud Speaker Button"
              className={"settings-switch" + (config.voiceChatEnabled ? " settings-switch--on" : "")}
              onClick={() => update({ voiceChatEnabled: !config.voiceChatEnabled })}
            >
              <span className="settings-switch__thumb" />
            </button>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Skip Code Blocks When Reading</div>
            <div className="settings-group__desc">Omit fenced source code blocks during speech synthesis</div>
          </div>
          <div className="settings-group__control">
            <button
              type="button"
              role="switch"
              aria-checked={config.voiceSkipCodeBlocks}
              aria-label="Skip Code Blocks When Reading"
              className={"settings-switch" + (config.voiceSkipCodeBlocks ? " settings-switch--on" : "")}
              onClick={() => update({ voiceSkipCodeBlocks: !config.voiceSkipCodeBlocks })}
            >
              <span className="settings-switch__thumb" />
            </button>
          </div>
        </div>
      </div>

      <h3 className="settings-group-heading">Status Chimes</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Mute All Chimes</div>
            <div className="settings-group__desc">Silence all synthesized status chimes globally</div>
          </div>
          <div className="settings-group__control">
            <button
              type="button"
              role="switch"
              aria-checked={config.chimeMuted}
              aria-label="Mute All Chimes"
              className={"settings-switch" + (config.chimeMuted ? " settings-switch--on" : "")}
              onClick={() => update({ chimeMuted: !config.chimeMuted })}
            >
              <span className="settings-switch__thumb" />
            </button>
          </div>
        </div>

        {chimeRows.map((row) => (
          <div key={row.key} className="settings-group__row">
            <div className="settings-group__info">
              <div className="settings-group__title">{row.title}</div>
              <div className="settings-group__desc">{row.desc}</div>
            </div>
            <div className="settings-group__control settings-group__control--inline">
              <button
                type="button"
                className="settings-icon-btn"
                title={`Preview ${row.title} chime`}
                aria-label={`Preview ${row.title} chime`}
                onClick={() => playStatusChime(row.kind, config, true)}
              >
                <Volume2 size={13} />
              </button>
              <button
                type="button"
                role="switch"
                aria-checked={config[row.key]}
                aria-label={row.title}
                className={"settings-switch" + (config[row.key] ? " settings-switch--on" : "")}
                onClick={() => update({ [row.key]: !config[row.key] } as AgentRuntimeConfigPatch)}
              >
                <span className="settings-switch__thumb" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
