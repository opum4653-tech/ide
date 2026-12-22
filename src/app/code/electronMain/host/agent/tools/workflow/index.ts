/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../mainAgent/core/hostPaths";
import { registerCheckpointAndSessionTools } from "./checkpoints";
import { registerCrossSessionTools } from "./crossSessionTool";
import { registerBatchTaskTool } from "./batchTaskTool";
import { registerContinuityTools } from "./continuityTools";
import { registerWorkflowFlowTools } from "./flow";
import { registerPlanAndArtifactTools } from "./planTasks";
import { registerPresentFilesTool } from "./presentFilesTool";
import { registerProjectMemoryAndOnboardingTools } from "./projectMemories";
import { registerRunStatusTool } from "./runStatusTool";
import { registerWorkflowScaffoldTools } from "./scaffold";
import { registerSkillReviewTool } from "./skillReviewTool";
import { registerUploadedFilesTool } from "./uploadedFilesTool";

export interface FlowToolsConfig {
  cwd?: string;
}

export default function appFlowTools(config: FlowToolsConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());
  return (pi: ExtensionAPI) => {
    registerPlanAndArtifactTools(pi, baseCwd);
    registerCheckpointAndSessionTools(pi, baseCwd);
    registerWorkflowFlowTools(pi, baseCwd);
    registerWorkflowScaffoldTools(pi, baseCwd);
    registerContinuityTools(pi, baseCwd);
    registerPresentFilesTool(pi, baseCwd);
    registerRunStatusTool(pi);
    registerUploadedFilesTool(pi, baseCwd);
    registerSkillReviewTool(pi, baseCwd);
    registerBatchTaskTool(pi, baseCwd);
    registerProjectMemoryAndOnboardingTools(pi, baseCwd);
    registerCrossSessionTools(pi, baseCwd);
  };
}
