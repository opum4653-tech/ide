/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from "@app/nls";
import { useSessionStore, type UserContentPart } from "@app/state/sessionStore";
import { useSessionsStore } from "@/stores/sessionsStore";
import { usePendingExpertStore } from "@app/state/pendingExpertStore";
import { useProjectsStore } from "@app/state/projectsStore";
import { ninsorAgentSend, ninsorAgentSendContent, ninsorAgentSetSessionExpert } from "@app/contract/ninsorAgentClient";
import { friendlyError } from "@app/platform/errorFormat";
import { EXPERT_PERSONA_BEGIN, EXPERT_PERSONA_END } from "@/lib/agent/personaMarkers";
import { useSplitPaneStore } from "@/layout/splitPaneController";
import type { AgentEntry } from "@app/sharedTypes";

export class PlaceholderNeverResolvedError extends Error {
  constructor(message = localize("session.notReady", "Session creation is still in progress. Please try again in a moment.")) {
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
    useSessionStore.getState().setError(friendlyError(localize("session.notReady", "Session creation is still in progress. Please try again in a moment.")));
    throw new PlaceholderNeverResolvedError();
  }

  useSessionStore.getState().migrateSession(args.pendingId, realId);
  useSessionsStore.getState().migrateSession(args.pendingId, realId);
  useSplitPaneStore.getState().migratePaneSession(args.pendingId, realId);

  let textForPi = args.text;

  if (deps.persona) {
    textForPi = `${EXPERT_PERSONA_BEGIN}\n${deps.persona.prompt}\n${EXPERT_PERSONA_END}\n\n${textForPi}`;
    await ninsorAgentSetSessionExpert(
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
        textForPi = `[Project "${deps.projectSeed.name}" Context & Guidelines]\n${deps.projectSeed.instructions.trim()}\n\n[User Message]\n${textForPi}`;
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
    ? ninsorAgentSendContent(realId, contentForPi, { autoMode: args.autoModelMode })
    : ninsorAgentSend(realId, textForPi, { autoMode: args.autoModelMode }));
  return { realId };
}

export function composeDiscoverBody(prompt: string, agent?: AgentEntry): string {
  if (!agent) return prompt;
  const promptBody = agent.raw ? extractMarkdownBody(agent.raw) : agent.description ?? "";
  return [
    `[Role Definition - ${agent.name}]`,
    `From now on, adopt the specialist persona below for this conversation and strictly follow the role definition.`,
    ``,
    promptBody,
    ``,
    `---`,
    `User's first question:`,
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
