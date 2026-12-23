/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../../main/src/core/hostPaths";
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
