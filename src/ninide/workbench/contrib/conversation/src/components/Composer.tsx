/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useComposerAttachments } from "../composer/controller/useComposerAttachments";
import { MentionPicker } from "./MentionPicker";
import { Mic, type LucideIcon } from "lucide-react";
import type { ElectronWindowApi } from "@ninide/platform/electron-api";
import { ChevronDownIcon } from "@ninide/ui-primitives/icons";
import {
  ModelSelector,
  PermissionPicker,
  SlashCommands,
  type ModelOption,
  type ThinkingLevel,
} from "@ninide/ui-workbench";
import { ThumbImg } from "@ninide/ui-experts/first-screen";
import { ContextUsagePill } from "./ContextUsagePill";
import { estimateSendCost } from "@/lib/billing/tokenEstimate";
import {
  blocks,
  assemblePrompt,
} from "@ninide/ui-contract/markdown/content-blocks";
import {
  createInputHistory,
  type InputHistory,
} from "@ninide/ui-contract/input-history";
import { InputAddMenu } from "./InputAddMenu";
import { useAgentRuntimeConfig } from "@ninide/ui-contract/pi-client";

import { toggleVoice as toggleVoiceImpl, type VoiceRecognition } from "../composer/controller/voiceRecognition";
import { readImageFile as readImageFileImpl, pickFiles as pickFilesImpl, pickImages as pickImagesImpl } from "../composer/controller/sendPayload";
import { send as sendImpl, enqueue as enqueueImpl } from "../composer/controller/send";
import { useExtensionText } from "../composer/controller/useExtensionText";
import { useComposerPaste } from "../composer/controller/useComposerPaste";
import { usePopovers } from "../composer/controller/usePopovers";
import { usePluginSlots } from "../composer/controller/usePluginSlots";
import { useInputHistory } from "../composer/controller/useInputHistory";
import { PluginToolbar } from "../composer/components/PluginToolbar";
import { ActionButtons } from "../composer/components/ActionButtons";
import { ComposerSetupHint, ComposerDropzone } from "../composer/components/ComposerOverlays";
import {
  ComposerBlocks,
  ComposerAttachmentChips,
  ComposerImageAttachmentChips,
} from "../composer/components/ComposerChips";
import { ComposerSceneTag } from "../composer/components/ComposerSceneTag";
import { ComposerMetaRow } from "../composer/components/ComposerMetaRow";

import type { AgentEntry } from "@ninide/shared-types";
import type { WorkspaceInfo } from "@ninide/ui-contract/pi-client";

export type ImageAttachment = {
  id: string;

  mediaType: string;
  data: string;
  name?: string;

  kind: "image" | "file";
};

export function ComposerInner({
  streaming,
  disabled,
  onSend,
   
  onSendContent,
  onCancel,
  placeholder,
  apiReady = true,
  onOpenSettings,
  onPlaceholder,
  onToast,
   
  modelId,
  autoModelMode,
  models,
  onModelChange,
  onAutoModelModeChange,
   
  thinkingLevel,
  onThinkingChange,
   
  cwd,
  workspaces,
  onSelectWorkspace,

  workspaceLoading,
   
  initialText,
  onInitialTextConsumed,
   
  sceneTag,
  onClearSceneTag,
   
  externalText,
  externalTextNonce,

  draft,
  draftKey,
  onDraftChange,
  onSelectMode,
  onSelectExpert,
  onSelectSkill,
  onNavigateConnectors,

  onEnqueue,
   
  activeExpertName,
   
  activeExpertAvatar,
   
  usageSessionId,
  usageMsgCount,
  extensionText,
  extensionTextNonce,
}: {
  streaming: boolean;
  disabled?: boolean;
  onSend: (text: string) => void;

  onSendContent?: (
    content: Array<
      | { type: "text"; text: string }
      | { type: "image"; mediaType: string; data: string; name?: string }
      | { type: "file"; mediaType: string; data: string; name?: string }
    >,
  ) => void | Promise<void>;
  onCancel: () => void;
  placeholder?: string;
  apiReady?: boolean;
  onOpenSettings?: () => void;
  onPlaceholder?: (label: string) => void;
   
  onToast?: (msg: string) => void;
  /** @deprecated Kept for compatibility; the composer now uses one layout everywhere. */
  showMeta?: boolean;
   
  /** @deprecated The permission picker is always shown in the composer footer. */
  permissionInline?: boolean;
   
  modelId?: string;
  autoModelMode?: boolean;
   
  models?: ModelOption[];
  onModelChange?: (id: string) => void;
  onAutoModelModeChange?: (enabled: boolean) => void | Promise<void>;
   
  cwd?: string;
  workspaces?: WorkspaceInfo[];
  onSelectWorkspace?: (cwd: string) => void;

  workspaceLoading?: boolean;
   
  initialText?: string;
  onInitialTextConsumed?: () => void;

  sceneTag?: { label: string; icon: LucideIcon } | null;
   
  onClearSceneTag?: () => void;
   
  thinkingLevel?: ThinkingLevel;
   
  onThinkingChange?: (level: ThinkingLevel) => void;
   
  externalText?: string;
   
  externalTextNonce?: number;

  draft?: string;
   
  draftKey?: string | number;
   
  onDraftChange?: (text: string) => void;
   
  onSelectMode?: (modeId: string) => void;
   
  onSelectExpert?: (agent: AgentEntry) => void;
   
  onSelectSkill?: (skillName: string) => void;
   
  onNavigateConnectors?: () => void;
   
  onEnqueue?: (text: string, content?: Array<{ type: "text"; text: string } | { type: "image"; mediaType: string; data: string; name?: string } | { type: "file"; mediaType: string; data: string; name?: string }>) => void;
   
  activeExpertName?: string;
   
  activeExpertAvatar?: string;
   
  usageSessionId?: string;
   
  usageMsgCount?: number;
   
  extensionText?: string;
  extensionTextNonce?: number;
}) {
  const [text, setText] = useState("");

  const { attachments, setAttachments, images, setImages, dragActive } = useComposerAttachments({ onToast });

  const textRef = useRef<string>("");
  useEffect(() => {
    textRef.current = text;
  }, [text]);

  const cost = useMemo(() => estimateSendCost(text), [text]);

  const histRef = useRef<InputHistory>(createInputHistory(50));
  const histCursorRef = useRef<number>(0);
  const draftRef = useRef<string>("");

  const blockList = useMemo(() => {
    const list = [];
    if (activeExpertName) list.push(blocks.expert({ name: activeExpertName, path: "", scope: "local", raw: "" }));
    if (sceneTag) list.push(blocks.skill(sceneTag.label));
    for (const p of attachments) list.push(blocks.file(p));
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeExpertName, sceneTag, attachments]);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<VoiceRecognition | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);

  const updateText = (next: string | ((prev: string) => string)) => {
    const value =
      typeof next === "function"
        ? (next as (p: string) => string)(textRef.current)
        : next;
    textRef.current = value;
    setText(value);
    onDraftChange?.(value);
  };

  const toggleVoice = () =>
    toggleVoiceImpl({
      listening,
      setListening,
      recognitionRef,
      updateText,
      onToast,
      onPlaceholder,
    });

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort?.();
    };
  }, []);

  const readImageFile = (file: File) => readImageFileImpl(file, onToast);

  const runtimeCfg = useAgentRuntimeConfig();

  const send = () =>
    sendImpl({
      text, attachments, images, sceneTag, pluginCommands,
      streaming, disabled, apiReady,
      onSend, onSendContent, onEnqueue, onClearSceneTag, onToast,
      setAttachments, setImages, setCursorPos, updateText,
      histRef, histCursorRef, draftRef,
    });
  const enqueue = () =>
    enqueueImpl({
      text, attachments, images, sceneTag, pluginCommands,
      streaming, disabled, apiReady,
      onSend, onSendContent, onEnqueue, onClearSceneTag, onToast,
      setAttachments, setImages, setCursorPos, updateText,
      histRef, histCursorRef, draftRef,
    });

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (disabled || !apiReady) return;
      if (e.key.toLowerCase() === "l") {
        e.preventDefault();
        setText("");
        updateText("");
        return;
      }
      if (e.key === "Enter" && !e.defaultPrevented && text.trim()) {

        e.preventDefault();
        if (streaming) {
          if (runtimeCfg.newMessageBehavior === "interrupt") {
            onCancel?.();
            send();
          } else {
            enqueue();
          }
        } else {
          send();
        }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, streaming, disabled, apiReady, setText, updateText, enqueue, send]);

  const pickFiles = async () => pickFilesImpl(setAttachments);
  const pickImages = async () => pickImagesImpl(setImages, onToast);

  const ph = (label: string) => onPlaceholder?.(label);

  const { pluginComposerContributions, pluginComposerSlots, pluginToolbarActions, pluginCommands } = usePluginSlots();

  const [cursorPos, setCursorPos] = useState(0);

  useExtensionText({
    ref, text, setText, setCursorPos,
    initialText, onInitialTextConsumed,
    extensionText, extensionTextNonce,
    externalText, externalTextNonce,
    draft, draftKey, updateText,
  });

  const onPaste = useComposerPaste({
    ref, text, setImages, updateText, setCursorPos, onToast,
    electronApi: (window as unknown as { api?: ElectronWindowApi }).api,
  });

  const { mention, setMention, anchorRect, handleMentionSelect, handleSlashPick, slashVisible } = usePopovers({
    ref, text, cursorPos, apiReady, streaming, disabled, updateText, setCursorPos,
  });

  const { onKeyDown: onTextareaKeyDown } = useInputHistory({
    ref, text, cursorPos, updateText, slashVisible,
    histRef, histCursorRef, draftRef,

    onSend: () => {
      if (streaming) {
        if (runtimeCfg.newMessageBehavior === "interrupt") {
          onCancel?.();
          send();
        } else {
          enqueue();
        }
      } else {
        send();
      }
    },
  });

  const showModelPicker = !!onModelChange && !!models;
  const showWorkspacePicker = !!onSelectWorkspace && !!workspaces;
  const showProjectMetaRow =
    showWorkspacePicker &&
    !(cwd && cwd.trim().length > 0) &&
    (usageMsgCount ?? 0) === 0;

  const composerCls = [
    "wb-composer",
    !apiReady && "wb-composer--disabled",
  ].filter(Boolean).join(" ");

  return (
    <div className="wb-composer-wrap">
      {showProjectMetaRow && (
        <ComposerMetaRow
          showWorkspacePicker={showWorkspacePicker}
          cwd={cwd}
          workspaces={workspaces}
          onSelectWorkspace={onSelectWorkspace}
          workspaceLoading={workspaceLoading}
          onPlaceholder={ph}
        />
      )}
      <section className={composerCls}>
        <ComposerSetupHint visible={!apiReady} onOpenSettings={onOpenSettings} />

        <ComposerDropzone visible={dragActive} />

        <ComposerBlocks
          blocks={blockList.filter((b) => b.kind !== "file")}
          fullTitle={assemblePrompt(blockList)}
        />

        {(attachments.length > 0 || images.length > 0) && (
          <div className="composer-attachments-row">
            <ComposerAttachmentChips
              attachments={attachments}
              onRemove={(path) => setAttachments((prev) => prev.filter((p) => p !== path))}
            />

            <ComposerImageAttachmentChips
              images={images}
              onRemove={(id) => setImages((prev) => prev.filter((p) => p.id !== id))}
            />
          </div>
        )}

        <ComposerSceneTag sceneTag={sceneTag} onClear={onClearSceneTag} />

        <textarea
          ref={ref}
          className="wb-composer__input"
          rows={1}
          value={text}
          disabled={disabled || !apiReady}
          placeholder={
            apiReady
              ? sceneTag
                ? ""  
                : placeholder ?? "Ask anything — @ to mention, / for commands, ⏎ to send"
              : "Configure an API Key in Settings to get started"
          }
          onChange={(e) => {
            updateText(e.target.value);
            setCursorPos(e.target.selectionStart ?? e.target.value.length);
             
            histCursorRef.current = histRef.current.items.length;
          }}
          onSelect={(e) =>
            setCursorPos((e.target as HTMLTextAreaElement).selectionStart ?? cursorPos)
          }
          onPaste={onPaste}
          onClick={(e) =>
            setCursorPos((e.target as HTMLTextAreaElement).selectionStart ?? cursorPos)
          }
          onKeyUp={(e) =>
            setCursorPos((e.target as HTMLTextAreaElement).selectionStart ?? cursorPos)
          }
          onKeyDown={onTextareaKeyDown}
        />
        {null}
        <MentionPicker
          open={mention !== null}
          query={mention?.query ?? ""}
          cwd={cwd ?? ""}
          anchorRect={anchorRect}
          onSelect={handleMentionSelect}
          onDismiss={() => setMention(null)}
        />
        {null}
        <SlashCommands
          text={text}
          cursor={cursorPos}
          pluginCommands={pluginCommands}
          onPick={handleSlashPick}
          anchorRect={anchorRect}
          cwd={cwd}
        />
        <div className="wb-composer__footer">
          <InputAddMenu
            onPickFiles={pickFiles}
            onPickImages={pickImages}
            onSelectMode={onSelectMode}
            onSelectExpert={onSelectExpert}
            onSelectSkill={(name) => {
              onSelectSkill?.(name);
              if (!onSelectSkill) {
                updateText((prev) => {
                  const prefix = prev.endsWith(" ") || prev === "" ? "" : " ";
                  return prev + prefix + `/${name} `;
                });
                requestAnimationFrame(() => ref.current?.focus());
              }
            }}
            onNavigateConnectors={onNavigateConnectors}
          />
          <PluginToolbar
            contributions={pluginComposerContributions as never}
            slots={pluginComposerSlots as never}
            toolbarActions={pluginToolbarActions as never}
            updateText={updateText}
            textareaRef={ref}
            onPlaceholder={ph}
          />
          {activeExpertName && (
            <span className="wb-composer__expert-badge" title={`Active Expert: ${activeExpertName}`}>
              <ThumbImg name={activeExpertName} local={activeExpertAvatar} size={18} shape="circle" />
              {activeExpertName}
            </span>
          )}
          {showModelPicker ? (
            <ModelSelector
              modelId={modelId}
              autoMode={autoModelMode}
              models={models!}
              onModelChange={onModelChange!}
              onAutoModeChange={onAutoModelModeChange}
              thinkingLevel={thinkingLevel}
              onThinkingChange={onThinkingChange}
            />
          ) : (
            <button
              className="wb-composer__model"
              onClick={(e) => {
                e.stopPropagation();
                ph("Select a model");
              }}
            >
              Auto <ChevronDownIcon size="sm" />
            </button>
          )}
          {null}
          <div className="wb-composer__spacer" />
          {null}
          {text.trim() && cost.newTokens >= 100 && (
            <span
              className={"wb-composer__cost wb-composer__cost--" + cost.severity}
              title={`Est. ~${cost.newTokens} tokens${
                cost.projectedPct > 0 ? ` · ${cost.projectedPct}% of context` : ""
              }`}
            >
              {cost.label}
            </span>
          )}
          {usageSessionId && <ContextUsagePill sessionId={usageSessionId} onRefreshSignal={usageMsgCount} />}
          <PermissionPicker onToast={onToast} />
          <button
            className={
              "wb-composer__tool" + (listening ? " wb-composer__tool--active" : "")
            }
            onClick={(e) => {
              e.stopPropagation();
              toggleVoice();
            }}
            aria-label="Voice input"
            title={listening ? "Listening… click to stop" : "Voice input"}
          >
            <Mic size={16} />
          </button>
          <ActionButtons
            streaming={streaming}
            apiReady={apiReady}
            disabled={disabled}
            text={text}
            attachmentCount={attachments.length}
            listening={listening}
            onEnqueue={onEnqueue ? () => enqueue() : undefined}
            onSend={send}
            onCancel={onCancel}
          />
        </div>
      </section>
    </div>
  );
}

export const Composer = memo(ComposerInner);

export type ComposerProps = Parameters<typeof ComposerInner>[0];
