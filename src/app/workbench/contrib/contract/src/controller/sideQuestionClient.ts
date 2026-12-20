/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { invoke } from "@app/platform/electron-api";

export async function askSideQuestion(
  question: string,
  sessionId?: string,
): Promise<{ answer: string }> {
  return invoke<{ answer: string }>("app:channel", {
    channel: "editorAi",
    command: "sideQuestion",
    arg: {
      question,
      ...(sessionId ? { sessionId } : {}),
    },
  });
}

export async function submitSessionSecret(
  key: string,
  value: string,
): Promise<{ ok: true; key: string; encrypted: boolean }> {
  return invoke<{ ok: true; key: string; encrypted: boolean }>("secrets:submit", {
    key,
    value,
  });
}
