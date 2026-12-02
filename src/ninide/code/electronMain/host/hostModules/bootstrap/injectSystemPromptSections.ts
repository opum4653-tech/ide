/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface InjectSystemPromptSectionsDeps {

  cwd: string;

  context: { get: (key: string) => unknown };

  piResources: { readWorkspaceInstructions: (cwd: string) => Promise<string | undefined> };

  describeCompatibilityAdapterCommandsMarkdown: (adapterIds: string[]) => string | undefined | null;

  activeAdapterIds: ReadonlySet<string>;
}

interface SystemPromptService {
  section?: (section: { name: string; order: number; text: string }) => () => void;
}

export async function injectSystemPromptSections(
  deps: InjectSystemPromptSectionsDeps,
): Promise<{ workspace: boolean; adapters: boolean }> {
  const { cwd, context, piResources, describeCompatibilityAdapterCommandsMarkdown, activeAdapterIds } = deps;

  const agentInstructions = context.get("agentInstructions") as { read?: (request?: { cwd?: string }) => Promise<string> } | undefined;
  const workspaceInstructions = agentInstructions?.read
    ? await agentInstructions.read({ cwd })
    : await piResources.readWorkspaceInstructions(cwd);
  let workspaceInjected = false;
  if (workspaceInstructions) {
    const systemPrompt = context.get("systemPrompt") as SystemPromptService | undefined;
    systemPrompt?.section?.({ name: "agent-instructions:workspace", order: 10, text: workspaceInstructions });
    workspaceInjected = true;
  }

  let adapterInjected = false;
  if (activeAdapterIds.size > 0) {
    const adapterMarkdown = describeCompatibilityAdapterCommandsMarkdown([...activeAdapterIds]);
    if (adapterMarkdown) {
      const systemPrompt = context.get("systemPrompt") as SystemPromptService | undefined;
      systemPrompt?.section?.({ name: "agent-instructions:pi-compatibility", order: 20, text: adapterMarkdown });
      adapterInjected = true;
    }
  }

  return { workspace: workspaceInjected, adapters: adapterInjected };
}
