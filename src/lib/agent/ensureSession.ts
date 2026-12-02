/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { piNewSession } from "./piClient";
import { useSessionStore } from "@/stores/sessionStore";
import { useSessionsStore } from "@/stores/sessionsStore";

export async function ensureSession(): Promise<string> {
  const existing = useSessionStore.getState().sessionId;
  if (existing) return existing;

  const cwd = useSessionsStore.getState().homeCwd;
  if (!cwd) throw new Error("会话尚未就绪（缺少工作目录），请先发起一个任务");

  const sessionId = await piNewSession(cwd);
  useSessionsStore.getState().setCurrent(sessionId);
  useSessionsStore.getState().upsert({ sessionId, title: "新任务", cwd, status: "completed" });
  useSessionStore.getState().setSession(sessionId);
  return sessionId;
}
