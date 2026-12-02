/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useSessionStore, type UserContentPart } from "@/stores/sessionStore";
import { useSessionsStore } from "@/stores/sessionsStore";
import { usePendingExpertStore } from "@/stores/pendingExpertStore";
import { useProjectsStore } from "@/stores/projectsStore";
import { piSend, piSendContent, piSetSessionExpert } from "@/lib/agent/piClient";
import { friendlyError } from "@/lib/platform/errorFormat";
import { EXPERT_PERSONA_BEGIN, EXPERT_PERSONA_END } from "@/lib/agent/personaMarkers";
import type { AgentEntry } from "@ninide/shared-types";

export class PlaceholderNeverResolvedError extends Error {
  constructor(message = "会话创建尚未完成，请稍后再试") {
    super(message);
    this.name = "PlaceholderNeverResolvedError";
  }
}

export interface PersonaSpec {
  expertId: string;
  name: string;
  source: string;
  avatarLocal?: string;
   
  prompt: string;
}

export interface ProjectSeed {
  id: string;
  name: string;
   
  instructions?: string;
}

export interface NewSessionFlowDeps {

  awaitPendingNewSession?: () => Promise<string | null>;
   
  persona?: PersonaSpec;
   
  projectSeed?: ProjectSeed;

  registerProjectConversation?: boolean;
}

export interface NewSessionFlowArgs {
   
  pendingId: string;
   
  promise: Promise<string>;
   
  text: string;
   
  content?: UserContentPart[];

  cwd: string;
  autoModelMode?: boolean;
  flowDeps?: NewSessionFlowDeps;
}

export async function newSessionFlow(args: NewSessionFlowArgs): Promise<{ realId: string }> {
  const deps: NewSessionFlowDeps = args.flowDeps ?? {};
  let realId = await args.promise;

  if (!realId || realId.startsWith("__pending_")) {
    const refreshed = await (deps.awaitPendingNewSession ?? (async () => null))();
    if (refreshed && !refreshed.startsWith("__pending_")) realId = refreshed;
  }
  if (!realId || realId.startsWith("__pending_")) {
    useSessionStore.getState().setError(friendlyError("会话创建尚未完成，请稍后再试"));
    throw new PlaceholderNeverResolvedError();
  }

  useSessionStore.getState().migrateSession(args.pendingId, realId);
  useSessionsStore.getState().migrateSession(args.pendingId, realId);

  let textForPi = args.text;

  if (deps.persona) {
    textForPi = `${EXPERT_PERSONA_BEGIN}\n${deps.persona.prompt}\n${EXPERT_PERSONA_END}\n\n${textForPi}`;
    await piSetSessionExpert(
      realId,
      deps.persona.expertId,
      deps.persona.name,
      deps.persona.source,
      deps.persona.avatarLocal,
    );
    useSessionsStore.getState().upsert({
      sessionId: realId,
      expertId: deps.persona.expertId,
      expertName: deps.persona.name,
      expertAvatar: deps.persona.avatarLocal,
    });
    usePendingExpertStore.getState().clear();
  }

  const shouldRegister = deps.registerProjectConversation ?? Boolean(deps.projectSeed);
  if (deps.projectSeed && shouldRegister) {
    useProjectsStore.getState().addConversation(deps.projectSeed.id, {
      sessionId: realId,
      title: deps.projectSeed.name,
      createdAt: new Date().toISOString(),
    });
    if (deps.projectSeed.instructions?.trim() && textForPi.trim().length > 0) {

      const project = useProjectsStore
        .getState()
        .projects.find((p) => p.id === deps.projectSeed!.id);
      const isFirst = project?.conversations.length === 1;  
      if (isFirst) {
        textForPi = `[项目「${deps.projectSeed.name}」背景与规范]\n${deps.projectSeed.instructions.trim()}\n\n[用户消息]\n${textForPi}`;
      }
    }
  }

  const contentForPi = args.content
    ? (() => {
        let wrapped = false;
        return args.content.map((part) => {
          if (part.type !== "text" || wrapped) return part;
          wrapped = true;
          return { ...part, text: textForPi };
        });
      })()
    : undefined;
  await (contentForPi
    ? piSendContent(realId, contentForPi, { autoMode: args.autoModelMode })
    : piSend(realId, textForPi, { autoMode: args.autoModelMode }));
  return { realId };
}

export function composeDiscoverBody(prompt: string, agent?: AgentEntry): string {
  if (!agent) return prompt;
  const promptBody = agent.raw ? extractMarkdownBody(agent.raw) : agent.description ?? "";
  return [
    `【角色设定 — ${agent.name}】`,
    `从现在开始，你将以下述专家身份进行本次对话。请严格遵循角色定义。`,
    ``,
    promptBody,
    ``,
    `---`,
    `用户的第一个问题：`,
    ``,
    prompt,
  ].join("\n");
}

function extractMarkdownBody(raw: string): string {
  const trimmed = raw.trimStart();
  if (!trimmed.startsWith("---")) return raw.trim();
  const afterOpen = trimmed.indexOf("\n");
  if (afterOpen === -1) return raw.trim();
  const rest = trimmed.slice(afterOpen + 1);
  const closeIdx = rest.search(/\n---\s*(\n|$)/);
  if (closeIdx === -1) return raw.trim();
  return rest.slice(closeIdx + 1).replace(/^\n---\s*/, "").trim();
}
