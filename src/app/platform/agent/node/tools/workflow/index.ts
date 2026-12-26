/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../host/core/hostPaths";
import { registerCheckpointAndSessionTools } from "./continuity/checkpoints";
import { registerCrossSessionTools } from "./continuity/crossSessionTool";
import { registerBatchTaskTool } from "./tasks/batchTaskTool";
import { registerContinuityTools } from "./continuity/continuityTools";
import { registerWorkflowFlowTools } from "./tasks/flow";
import { registerPlanAndArtifactTools } from "./tasks/planTasks";
import { registerPresentFilesTool } from "./files/presentFilesTool";
import { registerProjectMemoryAndOnboardingTools } from "./continuity/projectMemories";
import { registerRunStatusTool } from "./tasks/runStatusTool";
import { registerWorkflowScaffoldTools } from "./scaffold/scaffold";
import { registerSkillReviewTool } from "./scaffold/skillReviewTool";
import { registerUploadedFilesTool } from "./files/uploadedFilesTool";

export interface FlowToolsConfig {
  cwd?: string;
}

export default function appFlowTools(config: FlowToolsConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  return (ninsorAgent: ExtensionAPI) => {
    registerPlanAndArtifactTools(ninsorAgent, baseCwd);
    registerCheckpointAndSessionTools(ninsorAgent, baseCwd);
    registerWorkflowFlowTools(ninsorAgent, baseCwd);
    registerWorkflowScaffoldTools(ninsorAgent, baseCwd);
    registerContinuityTools(ninsorAgent, baseCwd);
    registerPresentFilesTool(ninsorAgent, baseCwd);
    registerRunStatusTool(ninsorAgent);
    registerUploadedFilesTool(ninsorAgent, baseCwd);
    registerSkillReviewTool(ninsorAgent, baseCwd);
    registerBatchTaskTool(ninsorAgent, baseCwd);
    registerProjectMemoryAndOnboardingTools(ninsorAgent, baseCwd);
    registerCrossSessionTools(ninsorAgent, baseCwd);
  };
}
