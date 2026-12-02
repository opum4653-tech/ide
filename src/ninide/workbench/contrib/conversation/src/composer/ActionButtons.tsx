/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Square } from "lucide-react";
import { SendPlaneIcon } from "@ninide/ui-primitives/icons";

export interface ActionButtonsProps {
   
  streaming: boolean;
   
  apiReady: boolean;
   
  disabled?: boolean;
   
  text: string;
   
  attachmentCount: number;
   
  listening: boolean;
   
  onEnqueue?: (text: string) => void;
   
  onSend: (text: string) => void;
   
  onCancel: () => void;
}

export function ActionButtons(props: ActionButtonsProps) {
  const {
    streaming,
    apiReady,
    disabled,
    text,
    attachmentCount,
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
            +
          </button>
        )}
        <button
          className="wb-composer__send wb-composer__send--stop"
          onClick={(e) => {
            e.stopPropagation();
            onCancel();
          }}

          disabled={false}
          aria-label="Stop generating"
          title="Stop generating (interrupt if the assistant is unresponsive)"
        >
          <Square size={12} strokeWidth={2.5} aria-hidden="true" />
        </button>
      </>
    );
  }
  return (
    <button
      className={
        "wb-composer__send" +
        (text.trim() === "" && attachmentCount === 0
          ? " wb-composer__send--empty"
          : "")
      }

      disabled={
        (text.trim() === "" && attachmentCount === 0) ||
        disabled ||
        streaming
      }
      onClick={(e) => {
        e.stopPropagation();
        onSend(text);
      }}
      aria-label="Send"
      title={!apiReady ? "Configure an API key first" : "Send message"}
    >
      <SendPlaneIcon size="md" />
    </button>
  );
}
