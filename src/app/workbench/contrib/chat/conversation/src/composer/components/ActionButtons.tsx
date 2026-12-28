/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ArrowUp, Plus, Square } from "lucide-react";
import { Spinner } from "@app/primitives";

export interface ActionButtonsProps {
   
  streaming: boolean;

  sending?: boolean;

  stopping?: boolean;
   
  apiReady: boolean;
   
  disabled?: boolean;
   
  text: string;
   
  attachmentCount: number;

  imageCount?: number;

  hasSceneTag?: boolean;
   
  listening: boolean;
   
  onEnqueue?: (text: string) => void;
   
  onSend: (text: string) => void;
   
  onCancel: () => void;
}

export function ActionButtons(props: ActionButtonsProps) {
  const {
    streaming,
    sending = false,
    stopping = false,
    apiReady,
    disabled,
    text,
    attachmentCount,
    imageCount = 0,
    hasSceneTag = false,
    listening,
    onEnqueue,
    onSend,
    onCancel,
  } = props;
  if (streaming) {
    return (
      <>
        {null}
        {onEnqueue && text.trim() !== "" && (
          <button
            className="wb-composer__send wb-composer__send--enqueue"
            onClick={(e) => {
              e.stopPropagation();
              onEnqueue(text);
            }}
            disabled={disabled || !apiReady}
            aria-label="Add to queue"
            title="Add to queue (sent automatically when the assistant finishes)"
          >
            <Plus size={14} strokeWidth={2.2} aria-hidden="true" />
          </button>
        )}
        <button
          className="wb-composer__send wb-composer__send--stop"
          onClick={(e) => {
            e.stopPropagation();
            onCancel();
          }}
          disabled={stopping}
          aria-label={stopping ? "Stopping generation" : "Stop generating"}
          title={stopping ? "Stopping…" : "Stop generating (interrupt if the assistant is unresponsive)"}
          data-testid="composer-stop-button"
        >
          {stopping ? (
            <Spinner size={13} label="Stopping" />
          ) : (
            <Square size={12} fill="currentColor" strokeWidth={2.5} aria-hidden="true" />
          )}
        </button>
      </>
    );
  }
  void listening;
  if (sending) {
    return (
      <button
        className="wb-composer__send"
        disabled
        aria-label="Sending"
        title="Sending…"
        data-testid="composer-sending-spinner"
      >
        <Spinner size={14} label="Sending" />
      </button>
    );
  }
  const hasContent =
    text.trim() !== "" || attachmentCount > 0 || imageCount > 0 || hasSceneTag;
  if (!hasContent) {
    return null;
  }
  return (
    <button
      className="wb-composer__send"
      disabled={disabled || streaming}
      onClick={(e) => {
        e.stopPropagation();
        onSend(text);
      }}
      aria-label="Send"
      title={!apiReady ? "Configure an API key first" : "Send message"}
    >
      <ArrowUp size={15} strokeWidth={2.1} aria-hidden="true" />
    </button>
  );
}
