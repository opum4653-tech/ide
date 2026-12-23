/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  loadSkills as piLoadSkills,
  loadSkillsFromDir as piLoadSkillsFromDir,
  formatSkillsForPrompt as piFormatSkillsForPrompt,
  type Skill,
  type LoadSkillsResult,
} from "@earendil-works/pi-coding-agent";
import { defaultAgentWorkspaceDir, piHome } from "../../../../../../packages/agents/main/src/core/hostPaths";

function defaultAgentDir(): string {
  return piHome();
}

export type { Skill, LoadSkillsResult };

export async function loadSkillsFromDir(options: { dir: string; source: string }): Promise<LoadSkillsResult> {
  return piLoadSkillsFromDir(options);
}

export async function loadSkills(options?: {
  cwd?: string;
  agentDir?: string;
  skillPaths?: string[];
  includeDefaults?: boolean;
}): Promise<LoadSkillsResult> {
  return piLoadSkills({
    cwd: options?.cwd ?? defaultAgentWorkspaceDir(),
    agentDir: options?.agentDir ?? defaultAgentDir(),
    skillPaths: options?.skillPaths ?? [],
    includeDefaults: options?.includeDefaults ?? true,
  });
}

export function formatSkillsForPrompt(skills: Skill[], fileReadTool: "read" | "bash" = "read"): string {
  return piFormatSkillsForPrompt(skills, fileReadTool);
}
