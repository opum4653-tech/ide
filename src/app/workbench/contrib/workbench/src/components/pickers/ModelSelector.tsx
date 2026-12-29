/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuItem,
  MenuPortal,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from "@app/primitives";
import {
  describeDynamicModelCommand,
  getModelCommandId,
  workbenchKeybindingService,
} from "@app/keybinding";
import { CommandMenuItem } from "@app/keybinding/react";
import { shortModelLabel } from "@app/shared";
import { Check, ChevronRight, Search, Settings2 } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

export type CapabilityHint = "vision" | "tools" | "reasoning" | "json_mode" | "streaming";

export interface ModelOption {
  id: string;
  label?: string;
  providerKind?: string;
  providerId?: string;
  apiBackend?: "chat_completions" | "responses" | "messages" | "google_genai" | "bedrock_converse" | "azure_responses" | "vertex_ai";
  capabilities?: CapabilityHint[];
  reasoning?: boolean;
  contextWindow?: number;
}

export function inferCapabilities(m: ModelOption): CapabilityHint[] {
  if (m.capabilities && m.capabilities.length > 0) return m.capabilities;
  const id = (m.id + " " + (m.label ?? "")).toLowerCase();
  const out: CapabilityHint[] = [];
  if (m.apiBackend === "messages") {
    out.push("vision", "tools", "reasoning", "json_mode");
    return out;
  }
  if (m.apiBackend === "responses") {
    out.push("vision", "tools", "json_mode");
    return out;
  }
  if (/gpt-4|gpt-5|o3|o4|claude|gemini|grok|qwen-vl|deepseek-vl|llava|vision|vl/i.test(id)) {
    out.push("vision");
  }
  if (/gpt-4|gpt-5|o3|o4|claude|gemini|grok|qwen|function[-_ ]?calling|tools/i.test(id)) {
    out.push("tools");
  }
  if (/o3|o4|gpt-5|deepseek[-_/]?(r1|v3|v4|reasoner)|reasoning|claude.*(opus|sonnet.*4)|gemini[-_.]?(2\.5|3)|qwen.*qwen|thinking/i.test(id)) {
    out.push("reasoning");
  }
  if (/gpt-4|gpt-3\.5|claude|gemini/i.test(id)) {
    out.push("json_mode");
  }
  return out;
}

export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh";

const EFFORT_TIERS: ReadonlyArray<{ id: ThinkingLevel; label: string }> = [
  { id: "off", label: "Off" },
  { id: "minimal", label: "Minimal" },
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High" },
  { id: "xhigh", label: "XHigh" },
];

const EMPTY_LABEL = "No models configured";
const SEARCH_THRESHOLD = 6;

export function ModelSelector({
  modelId,
  models,
  onModelChange,
  autoMode = false,
  onAutoModeChange,
  onOpenSettings,
  thinkingLevel,
  onThinkingChange,
}: {
  modelId?: string;
  models: ModelOption[];
  onModelChange: (id: string) => void;
  autoMode?: boolean;
  onAutoModeChange?: (enabled: boolean) => void | Promise<void>;
  onOpenSettings?: () => void;
  thinkingLevel?: ThinkingLevel;
  onThinkingChange?: (level: ThinkingLevel) => void;
}) {
  const baseId = useId();
  const triggerId = `${baseId}-trigger`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [recordingCommandId, setRecordingCommandId] = useState<string | null>(null);
  const [effortSubOpen, setEffortSubOpen] = useState(false);

  const sortedModels = useMemo(
    () =>
      [...models].sort((a, b) =>
        (a.label || a.id).localeCompare(b.label || b.id, undefined, {
          numeric: true,
          sensitivity: "base",
        }),
      ),
    [models],
  );

  const filteredModels = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return sortedModels;
    return sortedModels.filter((model) =>
      (model.label || model.id).toLowerCase().includes(normalized),
    );
  }, [sortedModels, query]);

  useEffect(() => {
    if (open) {
      setQuery("");
    } else {
      setRecordingCommandId(null);
      setEffortSubOpen(false);
    }
  }, [open]);

  const autoModeAvailable =
    typeof onAutoModeChange === "function" && (models.length > 0 || autoMode);
  const isAutoModeActive = autoModeAvailable && autoMode;
  const effortAvailable = typeof onThinkingChange === "function";

  const onModelChangeRef = useRef(onModelChange);
  const onAutoModeChangeRef = useRef(onAutoModeChange);
  const onThinkingChangeRef = useRef(onThinkingChange);
  const isAutoActiveRef = useRef(isAutoModeActive);
  onModelChangeRef.current = onModelChange;
  onAutoModeChangeRef.current = onAutoModeChange;
  onThinkingChangeRef.current = onThinkingChange;
  isAutoActiveRef.current = isAutoModeActive;

  useEffect(() => {
    workbenchKeybindingService.setDynamicCommands(
      "models",
      sortedModels.map((model) =>
        describeDynamicModelCommand(model.id, model.label, model.providerId),
      ),
    );
  }, [sortedModels]);

  useEffect(() => {
    const cleanups: Array<() => void> = [];
    for (const model of sortedModels) {
      cleanups.push(
        workbenchKeybindingService.registerHandler(getModelCommandId(model.id), () => {
          if (isAutoActiveRef.current) {
            void onAutoModeChangeRef.current?.(false);
          }
          onModelChangeRef.current(model.id);
          return true;
        }),
      );
    }
    if (effortAvailable) {
      for (const tier of EFFORT_TIERS) {
        cleanups.push(
          workbenchKeybindingService.registerHandler(
            `workbench.action.chat.thinking.${tier.id}`,
            () => {
              onThinkingChangeRef.current?.(tier.id);
              return true;
            },
          ),
        );
      }
    }
    return () => {
      for (const dispose of cleanups) dispose();
    };
  }, [sortedModels, effortAvailable]);
  const showSearch = sortedModels.length > SEARCH_THRESHOLD;

  const current = models.find((m) => m.id === modelId);
  const rawModelLabel = current?.label || current?.id || (models.length === 0 ? "" : modelId || "");
  const modelLabel = shortModelLabel(rawModelLabel) || rawModelLabel;
  const activeTierLabel = effortAvailable
    ? EFFORT_TIERS.find((t) => t.id === (thinkingLevel ?? "medium"))?.label ?? (thinkingLevel ?? "Medium")
    : undefined;
  const primaryTriggerLabel = isAutoModeActive
    ? "Auto"
    : modelLabel || (models.length === 0 ? EMPTY_LABEL : "Select model");

  return (
    <div className="model-selector">
      <Menu
        open={open}
        onOpenChange={(next) => {
          if (!next && (recordingCommandId || workbenchKeybindingService.isRecording())) return;
          setOpen(next);
        }}
      >
        <MenuTrigger asChild>
          <button
            id={triggerId}
            title={isAutoModeActive ? "Auto" : rawModelLabel || undefined}
            className="model-selector__trigger"
            type="button"
            aria-label="Select model"
          >
            <span className="model-selector__label">{primaryTriggerLabel}</span>
            {!isAutoModeActive && activeTierLabel && (
              <span className="model-selector__trigger-effort">{activeTierLabel}</span>
            )}
          </button>
        </MenuTrigger>

        <MenuPortal>
          <MenuContent
            className={
              "app-dropdown model-selector__menu" +
              (recordingCommandId ? " app-dropdown--recording" : "")
            }
            side="top"
            align="end"
            sideOffset={6}
            avoidCollisions
            collisionPadding={{ top: 8, right: 8, bottom: 38, left: 8 }}
            aria-label="Models"
            onEscapeKeyDown={(e) => {
              if (recordingCommandId || workbenchKeybindingService.isRecording()) {
                e.preventDefault();
              }
            }}
            onInteractOutside={(e) => {
              if (recordingCommandId || workbenchKeybindingService.isRecording()) {
                e.preventDefault();
              }
            }}
            onFocusOutside={(e) => {
              if (recordingCommandId || workbenchKeybindingService.isRecording()) {
                e.preventDefault();
              }
            }}
          >
            {showSearch && (
              <div className="app-dropdown__search model-selector__search">
                <Search size={12} strokeWidth={1.75} aria-hidden="true" />
                <input
                  type="text"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search models"
                  aria-label="Search models"
                  onKeyDown={(event) => event.stopPropagation()}
                />
              </div>
            )}

            <MenuGroup className="model-selector__list-scroll">
              {autoModeAvailable && (
                <MenuItem
                  className="app-dropdown__item"
                  onSelect={(event) => {
                    event.preventDefault();
                    void onAutoModeChange?.(!isAutoModeActive);
                  }}
                >
                  <span className="app-dropdown__item-label">Auto</span>
                  <span
                    className={
                      "model-selector__toggle" +
                      (isAutoModeActive ? " model-selector__toggle--checked" : "")
                    }
                    aria-hidden="true"
                  >
                    <span className="model-selector__toggle-thumb" />
                  </span>
                </MenuItem>
              )}

              {filteredModels.length === 0 && !isAutoModeActive && (
                <div className="model-selector__empty" role="presentation">
                  <span>{EMPTY_LABEL}</span>
                  {onOpenSettings ? (
                    <button
                      type="button"
                      className="model-selector__empty-action"
                      onClick={() => {
                        setOpen(false);
                        onOpenSettings();
                      }}
                    >
                      <Settings2 size={12} strokeWidth={1.75} />
                      Open settings
                    </button>
                  ) : null}
                </div>
              )}

              {!isAutoModeActive &&
                filteredModels.map((model) => {
                  const isActive = model.id === modelId;
                  const modelCommandId = getModelCommandId(model.id);
                  return (
                    <CommandMenuItem
                      key={model.id}
                      commandId={modelCommandId}
                      label={model.label || model.id}
                      ActionElement={MenuItem}
                      actionProps={{ title: model.id }}
                      dataTestId={`model-option-${model.id}`}
                      recording={recordingCommandId === modelCommandId}
                      onStartRecord={() => setRecordingCommandId(modelCommandId)}
                      onStopRecord={() => setRecordingCommandId(null)}
                      onSelect={() => {
                        setRecordingCommandId(null);
                        onModelChange(model.id);
                        setOpen(false);
                      }}
                      trailingIndicator={
                        isActive ? (
                          <Check
                            size={15}
                            strokeWidth={2}
                            className="model-selector__check"
                            aria-hidden="true"
                          />
                        ) : undefined
                      }
                    />
                  );
                })}
            </MenuGroup>

            {effortAvailable && (
              <>
                <MenuSeparator className="app-dropdown__divider" />
                <MenuSub
                  open={
                    effortSubOpen ||
                    Boolean(recordingCommandId?.startsWith("workbench.action.chat.thinking."))
                  }
                  onOpenChange={(next) => {
                    if (
                      !next &&
                      recordingCommandId?.startsWith("workbench.action.chat.thinking.")
                    ) {
                      return;
                    }
                    setEffortSubOpen(next);
                  }}
                >
                  <MenuSubTrigger className="app-dropdown__item">
                    <span className="app-dropdown__item-label">Effort</span>
                    <span className="app-dropdown__item-meta">
                      <span>{activeTierLabel}</span>
                      <ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" />
                    </span>
                  </MenuSubTrigger>
                  <MenuPortal>
                    <MenuSubContent
                      className={
                        "app-dropdown" +
                        (recordingCommandId?.startsWith("workbench.action.chat.thinking.")
                          ? " app-dropdown--recording"
                          : "")
                      }
                      sideOffset={6}
                      avoidCollisions
                      collisionPadding={{ top: 8, right: 8, bottom: 16, left: 8 }}
                      aria-label="Effort"
                      onEscapeKeyDown={(e) => {
                        if (recordingCommandId || workbenchKeybindingService.isRecording()) {
                          e.preventDefault();
                        }
                      }}
                      onInteractOutside={(e) => {
                        if (recordingCommandId || workbenchKeybindingService.isRecording()) {
                          e.preventDefault();
                        }
                      }}
                      onFocusOutside={(e) => {
                        if (recordingCommandId || workbenchKeybindingService.isRecording()) {
                          e.preventDefault();
                        }
                      }}
                    >
                      {EFFORT_TIERS.map((tier) => {
                        const chosen = (thinkingLevel ?? "medium") === tier.id;
                        const effortCommandId = `workbench.action.chat.thinking.${tier.id}`;
                        return (
                          <CommandMenuItem
                            key={tier.id}
                            commandId={effortCommandId}
                            label={tier.label}
                            ActionElement={MenuItem}
                            dataTestId={`effort-option-${tier.id}`}
                            recording={recordingCommandId === effortCommandId}
                            onStartRecord={() => setRecordingCommandId(effortCommandId)}
                            onStopRecord={() => setRecordingCommandId(null)}
                            onSelect={() => {
                              setRecordingCommandId(null);
                              onThinkingChange?.(tier.id);
                              setOpen(false);
                            }}
                            trailingIndicator={
                              chosen ? (
                                <Check
                                  size={15}
                                  strokeWidth={2}
                                  className="model-selector__check"
                                  aria-hidden="true"
                                />
                              ) : undefined
                            }
                          />
                        );
                      })}
                    </MenuSubContent>
                  </MenuPortal>
                </MenuSub>
              </>
            )}
          </MenuContent>
        </MenuPortal>
      </Menu>
    </div>
  );
}
