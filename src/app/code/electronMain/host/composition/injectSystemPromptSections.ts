/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface InjectSystemPromptSectionsDeps {

  cwd: string;

  context: { get: (key: string) => unknown };

  ninsorAgentResources: { readWorkspaceInstructions: (cwd: string) => Promise<string | undefined> };

  describeCompatibilityAdapterCommandsMarkdown: (adapterIds: string[]) => string | undefined | null;

  activeAdapterIds: ReadonlySet<string>;
}

interface SystemPromptService {
  section?: (section: { name: string; order: number; text: string }) => () => void;
}

export async function injectSystemPromptSections(
  deps: InjectSystemPromptSectionsDeps,
): Promise<{ workspace: boolean; adapters: boolean }> {
  const promptService = deps.context.get("systemPrompt") as SystemPromptService | undefined;
  const registerSection = typeof promptService?.section === "function" ? promptService.section.bind(promptService) : undefined;
  if (!registerSection) {
    return { workspace: false, adapters: false };
  }

  let workspaceInjected = false;
  let adaptersInjected = false;

  try {
    const workspaceInstructions = await deps.ninsorAgentResources.readWorkspaceInstructions(deps.cwd);
    if (typeof workspaceInstructions === "string" && workspaceInstructions.trim().length > 0) {
      registerSection({
        name: "workspace-instructions",
        order: 35,
        text: `<workspaceInstructions>\n${workspaceInstructions.trim()}\n</workspaceInstructions>`,
      });
      workspaceInjected = true;
    }
  } catch {
    // Non-fatal: workspace instructions may be absent or unreadable.
  }

  try {
    const adapterMarkdown = deps.describeCompatibilityAdapterCommandsMarkdown([...deps.activeAdapterIds]);
    if (typeof adapterMarkdown === "string" && adapterMarkdown.trim().length > 0) {
      registerSection({
        name: "compatibility-adapters",
        order: 45,
        text: `<compatibilityAdapters>\n${adapterMarkdown.trim()}\n</compatibilityAdapters>`,
      });
      adaptersInjected = true;
    }
  } catch {
    // Non-fatal: compatibility adapter summary is optional.
  }

  return { workspace: workspaceInjected, adapters: adaptersInjected };
}
