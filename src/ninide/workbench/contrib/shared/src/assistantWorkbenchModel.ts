/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type AssistantWorkspaceSection =
  | "inbox"
  | "calendar"
  | "tasks"
  | "workflows"
  | "rooms"
  | "buddies"
  | "network"
  | "capabilities"
  | "evidence"
  | "recovery";

export const ASSISTANT_TAB_SECTIONS: readonly AssistantWorkspaceSection[] = [
  "inbox",
  "calendar",
  "tasks",
  "workflows",
  "rooms",
  "buddies",
  "network",
  "capabilities",
  "evidence",
  "recovery",
];

export const ASSISTANT_TAB_ROUTE_BY_SECTION: Record<AssistantWorkspaceSection, string> = {
  inbox: "Assistant·Inbox",
  calendar: "Assistant·Calendar",
  tasks: "Assistant·Cross-Project Tasks",
  workflows: "Assistant·Workflows",
  rooms: "Assistant·Rooms",
  buddies: "Assistant·Assistants & Buddy",
  network: "Assistant·Open Network",
  capabilities: "Assistant·Capabilities & Policy",
  evidence: "Assistant·Evidence & Audit",
  recovery: "Assistant·Side-Effect Recovery",
};

export const ASSISTANT_TAB_LABEL_BY_SECTION: Record<AssistantWorkspaceSection, string> = {
  inbox: "Inbox",
  calendar: "Calendar",
  tasks: "Cross-Project Tasks",
  workflows: "Workflows",
  rooms: "Rooms",
  buddies: "Assistants & Agents",
  network: "Agent Network",
  capabilities: "Capabilities & Policies",
  evidence: "Evidence & Audit",
  recovery: "Side-Effect Recovery",
};

const ASSISTANT_SECTION_BY_ROUTE: Record<string, AssistantWorkspaceSection> = {
  ...Object.fromEntries(
    Object.entries(ASSISTANT_TAB_ROUTE_BY_SECTION).map(([section, route]) => [route, section]),
  ) as Record<string, AssistantWorkspaceSection>,
};

export function assistantWorkspaceSectionFromRoute(route: string): AssistantWorkspaceSection | undefined {
  return ASSISTANT_SECTION_BY_ROUTE[route];
}

export function assistantRouteForSection(section: AssistantWorkspaceSection): string {
  return ASSISTANT_TAB_ROUTE_BY_SECTION[section];
}
