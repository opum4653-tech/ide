/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useComposerAttachments } from "../composer/controller/useComposerAttachments";
import { MentionPicker } from "./MentionPicker";
import { AudioLines, ChevronDown, Mic, type LucideIcon } from "lucide-react";
import { Spinner } from "@app/primitives";
import {
  ModelSelector,
  PermissionPicker,
  SlashCommands,
  type ModelOption,
  type ThinkingLevel,
} from "@app/workbench";
import { ThumbImg } from "../parts/ThumbImg";
import { ContextUsagePill } from "./ContextUsagePill";
import { estimateSendCost } from "@/lib/billing/tokenEstimate";
import {
  blocks,
  assemblePrompt,
} from "@app/contract/markdown/contentBlocks";
import {
  createInputHistory,
  navigateHistory,
  type InputHistory,
} from "@app/contract/inputHistory";
import { InputAddMenu } from "./InputAddMenu";
import { useAgentRuntimeConfig } from "@app/contract/ninsorAgentClient";

import { toggleVoice as toggleVoiceImpl, type VoiceRecognition } from "../composer/controller/voiceRecognition";
import { playStatusChime } from "../composer/controller/chimes";
import { readImageFile as readImageFileImpl, pickFiles as pickFilesImpl, pickImages as pickImagesImpl } from "../composer/controller/sendPayload";
import { send as sendImpl, enqueue as enqueueImpl } from "../composer/controller/send";
import { useAdaptiveComposerLayout } from "../composer/controller/composerAdaptive";
import { useExtensionText } from "../composer/controller/useExtensionText";
import { usePopovers } from "../composer/controller/usePopovers";
import { usePluginSlots } from "../composer/controller/usePluginSlots";
import { PluginToolbar } from "../composer/components/PluginToolbar";
import { ComposerRichInput, type ComposerRichInputHandle } from "../composer/components/ComposerRichInput";
import { ActionButtons } from "../composer/components/ActionButtons";
import { LiveVoicePanel } from "../composer/components/LiveVoicePanel";
import { useLiveVoice } from "../composer/controller/useLiveVoice";
import { ComposerSetupHint, ComposerDropzone } from "../composer/components/ComposerOverlays";
import {
  ComposerBlocks,
  ComposerAttachmentChips,
  ComposerImageAttachmentChips,
} from "../composer/components/ComposerChips";
import { ComposerSceneTag } from "../composer/components/ComposerSceneTag";
import { ComposerMetaRow } from "../composer/components/ComposerMetaRow";
import { useRotatingComposerPlaceholder } from "../composer/controller/composerPlaceholders";

import type { AgentEntry } from "@app/sharedTypes";
import type { WorkspaceInfo } from "@app/contract/ninsorAgentClient";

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
  showMeta = true,
   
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
  metaPlacement = "auto",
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
  metaPlacement?: "auto" | "above" | "below";
   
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
  const [voiceStarting, setVoiceStarting] = useState(false);
  const [sendingBusy, setSendingBusy] = useState(false);
  const [stoppingBusy, setStoppingBusy] = useState(false);
  const sendSpinnerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopSpinnerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recognitionRef = useRef<VoiceRecognition | null>(null);
  const composerContainerRef = useRef<HTMLElement>(null);
  const richInputRef = useRef<ComposerRichInputHandle>(null);
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    ref.current = richInputRef.current?.getElement() ?? null;
  });

  useEffect(() => {
    if (streaming) {
      if (sendSpinnerTimerRef.current) {
        clearTimeout(sendSpinnerTimerRef.current);
        sendSpinnerTimerRef.current = null;
      }
      setSendingBusy(false);
    } else {
      if (stopSpinnerTimerRef.current) {
        clearTimeout(stopSpinnerTimerRef.current);
        stopSpinnerTimerRef.current = null;
      }
      setStoppingBusy(false);
    }
  }, [streaming]);

  useEffect(() => {
    return () => {
      if (sendSpinnerTimerRef.current) clearTimeout(sendSpinnerTimerRef.current);
      if (stopSpinnerTimerRef.current) clearTimeout(stopSpinnerTimerRef.current);
    };
  }, []);

  const hasMessages = (usageMsgCount ?? 0) > 0;
  const isDockedBelow =
    metaPlacement === "below" || (metaPlacement === "auto" && hasMessages);
  const showTopMetaRow = showMeta !== false && !isDockedBelow;
  const showBottomMetaRow = showMeta !== false && isDockedBelow;
  const { isLayoutLatched: adaptiveLatched } = useAdaptiveComposerLayout({
    text,
    attachmentCount: attachments.length,
    imageCount: images.length,
    hasSceneTag: Boolean(sceneTag),
    textareaRef: ref,
    containerRef: composerContainerRef,
  });
  const isLayoutLatched = showTopMetaRow || adaptiveLatched;

  const updateText = (next: string | ((prev: string) => string)) => {
    const value =
      typeof next === "function"
        ? (next as (p: string) => string)(textRef.current)
        : next;
    textRef.current = value;
    setText(value);
    onDraftChange?.(value);
  };

  const runtimeCfg = useAgentRuntimeConfig();

  const send = () => {
    playStatusChime("taskSent", runtimeCfg);
    if (sendSpinnerTimerRef.current) clearTimeout(sendSpinnerTimerRef.current);
    sendSpinnerTimerRef.current = setTimeout(() => {
      setSendingBusy(true);
    }, 120);
    void sendImpl({
      text, attachments, images, sceneTag, pluginCommands,
      streaming, disabled, apiReady,
      onSend, onSendContent, onEnqueue, onClearSceneTag, onToast,
      setAttachments, setImages, setCursorPos, updateText,
      histRef, histCursorRef, draftRef,
    }).finally(() => {
      if (sendSpinnerTimerRef.current) {
        clearTimeout(sendSpinnerTimerRef.current);
        sendSpinnerTimerRef.current = null;
      }
      setSendingBusy(false);
    });
  };
  const cancelWithFeedback = () => {
    if (stopSpinnerTimerRef.current) clearTimeout(stopSpinnerTimerRef.current);
    stopSpinnerTimerRef.current = setTimeout(() => {
      setStoppingBusy(true);
    }, 120);
    void Promise.resolve(onCancel()).finally(() => {
      if (stopSpinnerTimerRef.current) {
        clearTimeout(stopSpinnerTimerRef.current);
        stopSpinnerTimerRef.current = null;
      }
      setStoppingBusy(false);
    });
  };
  const enqueue = () => {
    playStatusChime("taskSent", runtimeCfg);
    enqueueImpl({
      text, attachments, images, sceneTag, pluginCommands,
      streaming, disabled, apiReady,
      onSend, onSendContent, onEnqueue, onClearSceneTag, onToast,
      setAttachments, setImages, setCursorPos, updateText,
      histRef, histCursorRef, draftRef,
    });
  };

  const [voiceLevels, setVoiceLevels] = useState<[number, number, number]>([0.28, 0.42, 0.28]);

  const toggleVoice = () =>
    toggleVoiceImpl({
      listening,
      setListening,
      setStarting: setVoiceStarting,
      recognitionRef,
      updateText,
      language: runtimeCfg.voiceLanguage,
      microphoneId: runtimeCfg.voiceMicDeviceId,
      submitKeywords: runtimeCfg.voiceSubmitKeywords,
      onAudioLevels: setVoiceLevels,
      onSubmitKeyword: () => {
        if (streaming) enqueue();
        else send();
      },
      onToast,
      onPlaceholder,
    });

  const liveVoice = useLiveVoice({
    provider: runtimeCfg.liveVoiceProvider,
    voiceName: runtimeCfg.voiceName,
    micDeviceId: runtimeCfg.voiceMicDeviceId,
    onToast,
  });

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort?.();
    };
  }, []);

  const readImageFile = (file: File) => readImageFileImpl(file, onToast);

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
        if (text.trim().startsWith("/btw")) {
          send();
          return;
        }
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

  const pickFiles = async () => pickFilesImpl(setAttachments, onToast);
  const pickImages = async () => pickImagesImpl(setImages, onToast);

  const ph = (label: string) => onPlaceholder?.(label);

  const { pluginComposerContributions, pluginComposerSlots, pluginToolbarActions, pluginCommands } = usePluginSlots();

  const [cursorPos, setCursorPos] = useState(0);

  useExtensionText({
    ref, text, setText, setCursorPos,
    initialText, onInitialTextConsumed,
    extensionText, extensionTextNonce,
    externalText, externalTextNonce,
    draft, draftKey,
    inlineSingleLine: !isLayoutLatched,
    updateText,
  });

  const { mention, setMention, mentionKeyDownRef, anchorRect, handleMentionSelect, handleSlashPick, slashVisible } = usePopovers({
    ref, text, cursorPos, apiReady, streaming, disabled, updateText, setCursorPos,
  });

  const handleHistoryNav = (direction: "up" | "down"): boolean => {
    if (direction === "up") {
      if (histCursorRef.current === histRef.current.items.length) {
        draftRef.current = textRef.current;
      }
      const r = navigateHistory(histRef.current, histCursorRef.current, "up", draftRef.current);
      if (r.text !== textRef.current) {
        histCursorRef.current = r.cursor;
        updateText(r.text);
        setCursorPos(r.text.length);
        requestAnimationFrame(() => richInputRef.current?.focusEnd());
        return true;
      }
      return false;
    }
    const r = navigateHistory(histRef.current, histCursorRef.current, "down", draftRef.current);
    if (r.cursor !== histCursorRef.current) {
      histCursorRef.current = r.cursor;
      updateText(r.text);
      setCursorPos(r.text.length);
      requestAnimationFrame(() => richInputRef.current?.focusEnd());
      return true;
    }
    return false;
  };

  const handleSubmitFromInput = () => {
    if (textRef.current.trim().startsWith("/btw")) {
      send();
      return;
    }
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
  };

  const showModelPicker = !!onModelChange && !!models;
  const showWorkspacePicker = !!onSelectWorkspace && !!workspaces;
  const movePickersBelow = showBottomMetaRow;
  const rotatingPlaceholder = useRotatingComposerPlaceholder(!placeholder && !sceneTag && text.length === 0);

  const modelControl = showModelPicker ? (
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
      Auto <ChevronDown size={12} aria-hidden="true" />
    </button>
  );

  const modeControl = <PermissionPicker onToast={onToast} />;

  const composerCls = [
    "wb-composer",
    isLayoutLatched ? "wb-composer--latched" : "wb-composer--inline",
  ].filter(Boolean).join(" ");

  return (
    <div className="wb-composer-wrap">
      {showTopMetaRow && (
        <ComposerMetaRow
          placement="above"
          showWorkspacePicker={showWorkspacePicker}
          cwd={cwd}
          workspaces={workspaces}
          onSelectWorkspace={onSelectWorkspace}
          workspaceLoading={workspaceLoading}
          onPlaceholder={ph}
          onToast={onToast}
        />
      )}
      {liveVoice.active && (
        <LiveVoicePanel
          status={liveVoice.status}
          provider={liveVoice.activeProvider}
          elapsedSeconds={liveVoice.elapsedSeconds}
          micMuted={liveVoice.micMuted}
          speakerMuted={liveVoice.speakerMuted}
          transcripts={liveVoice.transcripts}
          toolStatus={liveVoice.toolStatus}
          onToggleMicMute={liveVoice.toggleMicMute}
          onToggleSpeakerMute={liveVoice.toggleSpeakerMute}
          onEnd={() => void liveVoice.stopLiveVoice()}
        />
      )}
      <section
        ref={composerContainerRef}
        className={composerCls}
        data-composer-layout={isLayoutLatched ? "latched" : "inline"}
      >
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

        <div className="wb-composer__stage">
          <ComposerRichInput
            ref={richInputRef}
            value={text}
            disabled={disabled}
            placeholder={
              sceneTag
                ? ""
                : placeholder ?? rotatingPlaceholder.text
            }
            placeholderVisible={placeholder ? true : rotatingPlaceholder.visible}
            slashVisible={slashVisible || mention !== null}
            submitWithCtrlEnter={Boolean(runtimeCfg.submitWithCtrlEnter)}
            onChange={(nextValue, nextCursor) => {
              updateText(nextValue);
              setCursorPos(nextCursor);
              histCursorRef.current = histRef.current.items.length;
            }}
            onCursorChange={setCursorPos}
            onSend={handleSubmitFromInput}
            onHistoryNav={handleHistoryNav}
            onPasteFile={(file) => {
              void readImageFile(file).then((att) => {
                if (att) setImages((prev) => [...prev, att]);
              });
            }}
            onToast={onToast}
          />
          <MentionPicker
            open={mention !== null}
            query={mention?.query ?? ""}
            cwd={cwd ?? ""}
            anchorRect={anchorRect}
            keyDownHandlerRef={mentionKeyDownRef}
            onSelect={handleMentionSelect}
            onDismiss={() => setMention(null)}
          />
          <SlashCommands
            text={text}
            cursor={cursorPos}
            pluginCommands={pluginCommands}
            onPick={handleSlashPick}
            anchorRect={anchorRect}
            cwd={cwd}
          />
          <div className="wb-composer__footer">
            <div className="wb-composer__footer-left">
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
              <ThumbImg name={activeExpertName} local={activeExpertAvatar} size={16} shape="circle" />
              {activeExpertName}
            </span>
          )}
          </div>
          <div className="wb-composer__spacer wb-composer__footer-spacer" />
          <div className="wb-composer__footer-right">
          {!movePickersBelow && modelControl}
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
          {!movePickersBelow && modeControl}
          {runtimeCfg.voiceChatEnabled !== false && (
            <button
              type="button"
              className={
                "wb-composer__tool wb-composer__voice" + (listening ? " wb-composer__tool--listening" : "")
              }
              onClick={(e) => {
                e.stopPropagation();
                toggleVoice();
              }}
              aria-label={voiceStarting ? "Initializing microphone" : "Voice input"}
              title={
                voiceStarting
                  ? "Starting voice input…"
                  : listening
                    ? "Listening… click to stop"
                    : "Voice input"
              }
              data-testid="composer-voice-button"
            >
              {voiceStarting ? (
                <Spinner size={14} label="Starting voice input" />
              ) : listening ? (
                <span className="wb-voice-bars" aria-hidden="true">
                  <span className="wb-voice-bar" style={{ transform: `scaleY(${voiceLevels[0]})` }} />
                  <span className="wb-voice-bar" style={{ transform: `scaleY(${voiceLevels[1]})` }} />
                  <span className="wb-voice-bar" style={{ transform: `scaleY(${voiceLevels[2]})` }} />
                </span>
              ) : (
                <Mic size={15} strokeWidth={1.8} />
              )}
            </button>
          )}
          {runtimeCfg.liveVoiceEnabled !== false &&
            (liveVoice.active ||
              (!streaming &&
                !sendingBusy &&
                text.trim() === "" &&
                attachments.length === 0 &&
                images.length === 0 &&
                !sceneTag)) && (
            <button
              type="button"
              className={
                "wb-composer__tool wb-composer__live-voice" + (liveVoice.active ? " wb-composer__tool--listening" : "")
              }
              onClick={(e) => {
                e.stopPropagation();
                void liveVoice.toggleLiveVoice();
              }}
              aria-label={liveVoice.status === "connecting" ? "Connecting Live Voice" : "Live Voice Mode"}
              title={
                liveVoice.status === "connecting"
                  ? "Connecting Live Voice…"
                  : liveVoice.active
                    ? "End Live Voice"
                    : "Start Live Voice"
              }
              data-testid="composer-live-voice-button"
            >
              {liveVoice.status === "connecting" ? (
                <Spinner size={14} label="Connecting Live Voice" />
              ) : (
                <AudioLines size={15} strokeWidth={1.8} />
              )}
            </button>
          )}
          <ActionButtons
            streaming={streaming}
            sending={sendingBusy}
            stopping={stoppingBusy}
            apiReady={apiReady}
            disabled={disabled}
            text={text}
            attachmentCount={attachments.length}
            imageCount={images.length}
            hasSceneTag={Boolean(sceneTag)}
            listening={listening}
            onEnqueue={onEnqueue ? () => enqueue() : undefined}
            onSend={send}
            onCancel={cancelWithFeedback}
          />
          </div>
        </div>
        </div>
      </section>
      {showBottomMetaRow && (
        <ComposerMetaRow
          placement="below"
          showWorkspacePicker={showWorkspacePicker}
          cwd={cwd}
          workspaces={workspaces}
          onSelectWorkspace={onSelectWorkspace}
          workspaceLoading={workspaceLoading}
          onPlaceholder={ph}
          onToast={onToast}
          rightSlot={
            <>
              {modelControl}
              {modeControl}
            </>
          }
        />
      )}
    </div>
  );
}

export const Composer = memo(ComposerInner);

export type ComposerProps = Parameters<typeof ComposerInner>[0];
