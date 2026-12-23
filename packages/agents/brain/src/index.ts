/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory, ModelRuntime } from "@earendil-works/pi-coding-agent";
import type { Api, Model } from "@earendil-works/pi-ai";
import { BrainAgentController } from "./controller/agentController";
import { getCodebaseIndexer } from "../../../../src/app/code/electronMain/host/context/codebaseIndexer";
import { getUnifiedSearchEngine } from "../../../../src/app/code/electronMain/host/search/searchEngine";
import { createPiModelInvoker } from "./modelAdapter";
import { disposeBrainStorage, getBrainStorage } from "./runtimeStore";
import { getWindowCoherenceBus } from "./memory/windowCoherence";
import { buildSplitAgentPromptParts } from "../../../../src/app/code/electronMain/host/context/promptBuilder";
import { agentPermissionBridge } from "../../../../src/app/code/electronMain/host/bridges/agentPermissionBridge";

export { BrainAgentController } from "./controller/agentController";
export { applyBrainModeToExtension, resolveAllowedToolsForMode, toBrainMode, toExecutionMode } from "./controller/modePolicy";
export { PlanApprovalBridge } from "./controller/planApproval";
export { BackgroundTaskManager } from "./controller/backgroundTasks";
export {
  SessionRunCoordinator,
  getSessionRunCoordinator,
  resetSessionRunCoordinatorForTests,
} from "./controller/doorbellCoordinator";
export { BrainScheduleRunner } from "./controller/scheduleRunner";
export { ForkedSubagentCoordinator } from "./controller/forkedSubagent";
export { DurableGoalStore, toGoalView } from "./goal/goalStore";
export { GoalActivityTracker } from "./goal/goalActivity";
export { GoalJudgeRunner, createGoalStateProcessor, DEFAULT_GOAL_JUDGE_PROMPT } from "./goal/goalJudge";
export { TaskCompletionEvaluator, createWorkspaceVerificationScorer } from "./evals/taskCompletion";
export {
  CriticGateEvaluator,
  CRITIC_PASS_THRESHOLD,
  CRITIC_SCORER_ID,
  shouldRunCriticGate,
  type CriticEvaluationInput,
  type CriticVerdict,
} from "./evals/criticGate";
export {
  StrategyPlaybookService,
  createPlaybookRecallProcessor,
  type RecordStrategyOutcomeInput,
  type StrategyPlaybookMatch,
} from "./evals/strategyPlaybook";
export { ObservationalMemoryEngine } from "./memory/observationalMemory";
export { WorkingMemoryManager } from "./memory/workingMemory";
export { ThreadBranchManager } from "./memory/threadBranching";
export { SignalLane, formatSignalForContext } from "./signals/signalLane";
export { ProcessorRunner } from "./processors/processorRunner";
export { TripWire, isTripWire, TripWireRetryTracker } from "./processors/tripWire";
export { createDurableWorkflow, createWorkflowStep, DurableWorkflow } from "./workflows/workflowEngine";
export { createBrainStorageFromDriver, getBrainStorage, disposeBrainStorage } from "./runtimeStore";
export {
  TaskGraphStore,
  assignTaskIds,
  registerTaskGraphTools,
  summarizeTaskGraph,
  validateTaskDag,
} from "./workflows/taskGraph";
export { createTaskStateProcessor, DELTA_SNAPSHOT_CAP } from "./processors/taskProcessor";
export {
  PlanApprovalManager,
  registerPlanWorkflowTools,
  PENDING_PLAN_SLOT_KEY,
  PLAN_APPROVAL_WORKFLOW_ID,
} from "./workflows/planWorkflow";
export {
  createClarifierAndImpactGateProcessor,
  assessPromptClarityAndImpact,
} from "./processors/clarifierGate";
export {
  ExpectedReplyTracker,
  createExpectedReplyProcessor,
  type ExpectedReplyEntry,
} from "./processors/expectedReply";
export {
  ResourceLockManager,
  getSharedResourceLockManager,
  extractResourceLockKeys,
} from "../../main/src/core/resourceLocks";
export {
  createStuckDetectorProcessor,
  analyzeStuckSteps,
} from "./processors/stuckDetector";
export {
  registerCodeModeTools,
  runWorkspaceCodeMode,
  createWorkspaceCodeModeTools,
  buildCodeModeDeclarations,
} from "./tools/codeModeTool";
export {
  COMPACTION_WATCHDOG_TIMEOUT_MS,
  COMPACTION_COOLDOWN_MS,
  runBoundedCompaction,
  runScaledCompaction,
  markCompactionCompleted,
  shouldSkipRedundantCompaction,
  resetCompactionWatchdogForTests,
} from "./memory/compactionWatchdog";
export {
  recordSessionUsageSample,
  getSessionMetricsSnapshot,
  resetSessionMetricsForTests,
  type MetricsUsageCategory,
  type TurnUsageSample,
  type SessionMetricsSnapshot,
} from "./observability/sessionMetrics";
export {
  TurnTelemetryTracker,
  recordSessionTurnTelemetry,
  getLastTurnTelemetry,
  resetTurnTelemetryForTests,
  type TurnTelemetryMetrics,
} from "./observability/turnTelemetry";
export {
  KnowledgeService,
  normalizeWorkspaceScope,
  slugifyKnowledgeTitle,
  type RecalledKnowledgeHit,
} from "./memory/knowledgeService";
export { createSemanticRecallProcessor } from "./memory/semanticRecall";
export {
  runMemoryReflectionConsolidation,
  type DreamConsolidationOptions,
  type DreamConsolidationReport,
} from "./memory/reflectionJob";
export {
  WindowCoherenceBus,
  getWindowCoherenceBus,
  runWithRevisionCasRetry,
  type StateCoherenceNotice,
} from "./memory/windowCoherence";
export { TaskNotesStore, createTaskNotesProcessor, MAX_TASK_NOTES, MAX_TASK_NOTE_CHARS } from "./continuity/taskNotes";
export { HistoryArchiveStore, type HistorySearchHit, type ArchivedHistoryEntry } from "./continuity/historyArchive";
export { DelegationLedger, type DelegationRecord } from "./controller/delegationLedger";
export { createDanglingToolRepairProcessor, repairDanglingToolCalls } from "./processors/danglingToolRepair";
export { createToolOutputBudgetProcessor, applyToolOutputBudget, buildBoundedOutputSynopsis } from "./processors/outputBudget";
export { createInputSanitizerProcessor, sanitizeUntrustedText } from "./processors/inputSanitizer";
export { createFinishRecoveryProcessor } from "./processors/finishRecovery";
export { ToolReceiptStore, type ToolReceipt } from "./processors/toolReceipt";
export { ContextPinStore, createContextPinProcessor, computeContextBreakdown, type PinnedContextEntry, type ContextBreakdownReport } from "./memory/contextPin";
export { MultiPerspectiveReviewer, type PerspectiveCritique, type MultiPerspectiveReport } from "./evals/multiPerspective";
export { normalizeEscapedSnippet, parseRetryAfterHeaderMs } from "./processors/escapeDrift";
export {
  generateSessionTitle,
  deriveFallbackSessionTitle,
  normalizeGeneratedSessionTitle,
  isPlaceholderTitleName,
} from "./controller/sessionTitler";

export {
  assessTaskComplexity,
  effortForTier,
  strategyForTier,
  type TaskComplexityAssessment,
  type TaskComplexityTier,
} from "./routing/complexityRouter";

export interface BrainHostInitDeps {
  getModelRuntime: () => ModelRuntime | null | undefined;
  getFallbackModel?: () => Model<Api> | undefined;
  dispatchFollowUp?: (sessionId: string, text: string) => Promise<void>;
  emitRendererEvent?: (channel: string, payload: unknown) => void;
  shouldAutoTitleSession?: (sessionId: string) => boolean;
  onSessionTitle?: (ev: { sessionId: string; title: string }) => void;
  dbPath?: string;
}

let activeController: BrainAgentController | null = null;
let initPromise: Promise<BrainAgentController> | null = null;
let activeCoherenceUnsubscribe: (() => void) | null = null;

export async function initBrainHost(deps: BrainHostInitDeps): Promise<BrainAgentController> {
  if (activeController) return activeController;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const storage = await getBrainStorage(deps.dbPath);
    const modelInvoker = createPiModelInvoker({
      getModelRuntime: deps.getModelRuntime,
      getFallbackModel: deps.getFallbackModel,
    });
    const controller = new BrainAgentController({
      storage,
      modelInvoker,
      buildPrompt: async (args) => {
        const rawMode = await Promise.resolve(agentPermissionBridge.readMode()).catch(() => "agent");
        return buildSplitAgentPromptParts({
          baseSystemPrompt: args.baseSystemPrompt,
          baseCwd: args.baseCwd,
          promptText: args.promptText,
          mode: rawMode,
          model: args.model,
          thinkingLevel: args.thinkingLevel,
          activeTools: args.activeTools,
          sessionId: args.sessionId,
        });
      },
      dispatchFollowUp: deps.dispatchFollowUp,
      onGoalEvent: (ev) => {
        deps.emitRendererEvent?.("app://agent-event", {
          type: "brain:goal-update",
          sessionId: ev.sessionId,
          goal: ev.goal,
        });
      },
      onOmProgress: (progress) => {
        deps.emitRendererEvent?.("app://agent-event", {
          type: "brain:om-progress",
          progress,
        });
      },
      onPlanSubmitted: (plan) => {
        deps.emitRendererEvent?.("app://agent-event", {
          type: "brain:plan-submitted",
          plan,
        });
        const entries = plan.markdown
          .split(/\r?\n/u)
          .map((line) => /^\s*(?:[-*]\s+\[([ xX])\]\s+|(?:\d+\.|#{2,3})\s+)(.+)$/.exec(line))
          .filter((m): m is RegExpExecArray => Boolean(m && m[2]?.trim()))
          .slice(0, 40)
          .map((m) => ({
            content: m[2].trim(),
            status: (m[1] && m[1].toLowerCase() === "x" ? "completed" : "pending") as "pending" | "completed",
          }));
        const fileMatches = Array.from(
          new Set(
            Array.from(plan.markdown.matchAll(/`([a-zA-Z0-9_./\\-]+\.[a-zA-Z0-9]{1,8})`/g))
              .map((m) => m[1])
              .filter((p) => p.includes("/") || p.includes("\\")),
          ),
        ).slice(0, 16);
        deps.emitRendererEvent?.("pi://update", {
          sessionId: plan.threadId,
          type: "plan_proposal",
          proposal: {
            planId: plan.runId,
            sessionId: plan.threadId,
            title: plan.title || "Implementation Plan",
            markdown: plan.markdown,
            planFilePath: plan.planFile,
            affectedFiles: fileMatches,
            steps: entries,
            status: "awaiting_approval",
            updatedAt: plan.submittedAt,
          },
        });
      },
      onStuckNotice: (ev) => {
        deps.emitRendererEvent?.("pi://update", {
          sessionId: ev.sessionId,
          type: "corrective_nudge",
          title: ev.retrying
            ? `Stuck loop detected (${ev.mode}) - retrying with new guidance`
            : `Stuck loop stopped (${ev.mode})`,
          detail: ev.reason,
        });
      },
      onCriticVerdict: (ev) => {
        deps.emitRendererEvent?.("app://agent-event", {
          type: "brain:critic-result",
          sessionId: ev.sessionId,
          verdict: ev.verdict,
        });
        deps.emitRendererEvent?.("pi://update", {
          sessionId: ev.sessionId,
          type: "critic_result",
          verdict: ev.verdict,
        });
      },
      onHookExecuted: (ev) => {
        deps.emitRendererEvent?.("pi://update", {
          sessionId: ev.sessionId,
          type: "hook_execution",
          title: `${ev.eventType}${ev.toolName ? ` (${ev.toolName})` : ""}${ev.allowed ? "" : " blocked"}`,
          detail: ev.reason || undefined,
          allowed: ev.allowed,
        });
      },
      shouldAutoTitleSession: deps.shouldAutoTitleSession,
      onSessionTitle: deps.onSessionTitle,
    });
    activeCoherenceUnsubscribe?.();
    activeCoherenceUnsubscribe = getWindowCoherenceBus().onChange((notice) => {
      deps.emitRendererEvent?.("app://agent-event", {
        type: "brain:state-sync",
        sessionId: notice.threadId,
        slotKey: notice.slotKey,
        revision: notice.revision,
        updatedAt: notice.updatedAt,
      });
    });
    await controller.bootRecover();
    activeController = controller;
    return controller;
  })().finally(() => {
    initPromise = null;
  });

  return initPromise;
}

export function getBrainController(): BrainAgentController | null {
  return activeController;
}

export function createBrainExtensionFactory(baseCwd: string): ExtensionFactory {
  return (pi: ExtensionAPI) => {
    const controller = activeController;
    if (controller) {
      controller.registerExtension(pi, baseCwd);
    }
  };
}

export async function disposeBrainHost(): Promise<void> {
  activeCoherenceUnsubscribe?.();
  activeCoherenceUnsubscribe = null;
  getCodebaseIndexer().disposeWatchers();
  getUnifiedSearchEngine().disposeAll();
  activeController?.dispose();
  activeController = null;
  initPromise = null;
  await disposeBrainStorage();
}
