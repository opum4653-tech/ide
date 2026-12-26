/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/agent-controller/agent-controller.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type {
  BrainAgentMode,
  BrainGoalView,
  BrainOmProgress,
  CriticGateVerdict,
} from "../../../common/brainTypes";
import { registerGuardedTool } from "../../tools/common/toolSafety";
import { getWorkingMemorySnapshot, isVerificationStale } from "../../../../../code/electronMain/host/context/sessionTracker";
import { CriticGateEvaluator } from "../evals/criticGate";
import { MultiPerspectiveReviewer } from "../evals/multiPerspective";
import { createPlaybookRecallProcessor, StrategyPlaybookService } from "../evals/strategyPlaybook";
import { createWorkspaceVerificationScorer, TaskCompletionEvaluator } from "../evals/taskCompletion";
import { GoalActivityTracker } from "../goal/goalActivity";
import { createGoalStateProcessor, GoalJudgeRunner } from "../goal/goalJudge";
import { DurableGoalStore, toGoalView } from "../goal/goalStore";
import { ContextPinStore, createContextPinProcessor } from "../memory/contextPin";
import { KnowledgeService, normalizeWorkspaceScope } from "../memory/knowledgeService";
import { createObservationalMemoryProcessor } from "../memory/memoryProcessor";
import { ObservationalMemoryEngine } from "../memory/observationalMemory";
import { runMemoryReflectionConsolidation } from "../memory/reflectionJob";
import { createSemanticRecallProcessor } from "../memory/semanticRecall";
import { ThreadBranchManager } from "../memory/threadBranching";
import { WorkingMemoryManager } from "../memory/workingMemory";
import type { BrainModelInvoker } from "../../endpoint/modelAdapter";
import { recordBrainEvent, startBrainSpan } from "../observability/spanTracer";
import { createBrainPipeline, type BrainPipelineHandle } from "../processors/ninsorAgentHookBridge";
import { createClarifierAndImpactGateProcessor } from "../processors/clarifierGate";
import { createDanglingToolRepairProcessor } from "../processors/danglingToolRepair";
import { createExpectedReplyProcessor, ExpectedReplyTracker } from "../processors/expectedReply";
import { createFinishRecoveryProcessor } from "../processors/finishRecovery";
import { createInputSanitizerProcessor } from "../processors/inputSanitizer";
import { createToolOutputBudgetProcessor } from "../processors/outputBudget";
import { createStuckDetectorProcessor } from "../processors/stuckDetector";
import { createTaskStateProcessor } from "../processors/taskProcessor";
import { ToolReceiptStore } from "../processors/toolReceipt";
import { HistoryArchiveStore } from "../continuity/historyArchive";
import { createTaskNotesProcessor, TaskNotesStore } from "../continuity/taskNotes";
import type { BrainStorageBundle } from "../runtimeStore";
import { SignalLane } from "../signals/signalLane";
import { registerCodeModeTools } from "../tools/codeModeTool";
import { PlanApprovalManager, registerPlanWorkflowTools, type PendingPlanRecord } from "../workflows/planWorkflow";
import { registerTaskGraphTools, TaskGraphStore } from "../workflows/taskGraph";
import { BackgroundTaskManager } from "./backgroundTasks";
import { DelegationLedger } from "./delegationLedger";
import { ForkedSubagentCoordinator } from "./forkedSubagent";
import { applyBrainModeToExtension } from "./modePolicy";
import { PlanApprovalBridge } from "./planApproval";
import { BrainScheduleRunner } from "./scheduleRunner";
import { generateSessionTitle } from "./sessionTitler";

export interface BrainControllerOptions {
  storage: BrainStorageBundle;
  modelInvoker?: BrainModelInvoker;
  dispatchFollowUp?: (sessionId: string, text: string) => Promise<void>;
  onGoalEvent?: (event: { sessionId: string; goal: BrainGoalView | null }) => void;
  onOmProgress?: (progress: BrainOmProgress) => void;
  onPlanSubmitted?: (pending: PendingPlanRecord) => void;
  onCriticVerdict?: (event: { sessionId: string; verdict: CriticGateVerdict }) => void;
  onStuckNotice?: (event: { sessionId: string; mode: string; reason: string; retrying: boolean }) => void;
  onHookExecuted?: (event: {
    sessionId: string;
    eventType: string;
    toolName?: string;
    allowed: boolean;
    reason?: string;
  }) => void;
  shouldAutoTitleSession?: (sessionId: string) => boolean;
  onSessionTitle?: (event: { sessionId: string; title: string }) => void;
  bufferTokens?: number;
  messageTokens?: number;
  observationTokens?: number;
  buildPrompt?: (opts: {
    baseSystemPrompt: string;
    baseCwd: string;
    promptText?: string;
    sessionId?: string;
    activeTools?: readonly string[];
    thinkingLevel?: "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
    model?: { id?: string; provider?: string; reasoning?: boolean };
  }) => Promise<{ systemPrompt: string; turnContext?: string }>;
}

function extractLastUserText(messages: readonly AgentMessage[]): string | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as { role?: unknown; content?: unknown } | undefined;
    if (m?.role !== "user") continue;
    if (typeof m.content === "string" && m.content.trim()) return m.content;
    if (Array.isArray(m.content)) {
      const txt = m.content
        .filter((p): p is { type: "text"; text: string } => Boolean(p && typeof p === "object" && (p as { type?: unknown }).type === "text"))
        .map((p) => p.text)
        .join("");
      if (txt.trim()) return txt;
    }
  }
  return undefined;
}

export class BrainAgentController {
  readonly signalLane: SignalLane;
  readonly goalStore: DurableGoalStore;
  readonly taskGraph: TaskGraphStore;
  readonly goalActivity: GoalActivityTracker;
  readonly goalJudge: GoalJudgeRunner;
  readonly taskCompletion: TaskCompletionEvaluator;
  readonly observationalMemory: ObservationalMemoryEngine;
  readonly workingMemory: WorkingMemoryManager;
  readonly threadBranches: ThreadBranchManager;
  readonly knowledge: KnowledgeService;
  readonly backgroundTasks: BackgroundTaskManager;
  readonly schedules: BrainScheduleRunner;
  readonly subagents: ForkedSubagentCoordinator;
  readonly planApproval: PlanApprovalBridge;
  readonly planWorkflow: PlanApprovalManager;
  readonly expectedReplies: ExpectedReplyTracker;
  readonly criticGate: CriticGateEvaluator;
  readonly playbooks: StrategyPlaybookService;
  readonly taskNotes: TaskNotesStore;
  readonly historyArchive: HistoryArchiveStore;
  readonly delegationLedger: DelegationLedger;
  readonly toolReceipts: ToolReceiptStore;
  readonly contextPins: ContextPinStore;
  readonly multiReviewer: MultiPerspectiveReviewer;
  readonly pipeline: BrainPipelineHandle;

  private activeExtensionApi: ExtensionAPI | null = null;
  private readonly threadModes = new Map<string, BrainAgentMode>();
  private readonly titledSessions = new Set<string>();
  private readonly titlingInFlight = new Set<string>();

  constructor(private readonly options: BrainControllerOptions) {
    const { storage } = options;
    this.signalLane = new SignalLane(storage.signals);
    this.goalStore = new DurableGoalStore(storage.threadState);
    this.taskGraph = new TaskGraphStore(storage.threadState);
    this.goalActivity = new GoalActivityTracker(this.goalStore);
    this.goalJudge = new GoalJudgeRunner(this.goalStore, options.modelInvoker, storage.ops);
    this.taskCompletion = new TaskCompletionEvaluator(storage.ops, [createWorkspaceVerificationScorer()]);
    this.observationalMemory = new ObservationalMemoryEngine(storage.observationalMemory, {
      bufferTokens: options.bufferTokens,
      messageTokens: options.messageTokens,
      observationTokens: options.observationTokens,
      modelInvoker: options.modelInvoker,
      onProgress: options.onOmProgress,
    });
    this.workingMemory = new WorkingMemoryManager(storage.threadState);
    this.threadBranches = new ThreadBranchManager(storage.threadState, storage.observationalMemory);
    this.knowledge = new KnowledgeService(storage.knowledge);
    this.backgroundTasks = new BackgroundTaskManager(storage.ops, this.signalLane);
    this.schedules = new BrainScheduleRunner(this.signalLane, async (job) => {
      if (options.dispatchFollowUp) {
        await options.dispatchFollowUp(job.threadId, `[Scheduled Trigger: ${job.label}] ${job.prompt}`);
      }
    });
    this.subagents = new ForkedSubagentCoordinator(
      this.threadBranches,
      this.observationalMemory,
      this.workingMemory,
    );
    this.planApproval = new PlanApprovalBridge(this.goalStore, this.signalLane);
    this.planWorkflow = new PlanApprovalManager(
      storage.workflows,
      storage.threadState,
      this.planApproval,
      this.signalLane,
    );
    this.expectedReplies = new ExpectedReplyTracker();
    this.criticGate = new CriticGateEvaluator(storage.ops, options.modelInvoker);
    this.playbooks = new StrategyPlaybookService(this.knowledge, storage.ops);
    this.taskNotes = new TaskNotesStore(storage.threadState);
    this.historyArchive = new HistoryArchiveStore();
    this.delegationLedger = new DelegationLedger();
    this.toolReceipts = new ToolReceiptStore();
    this.contextPins = new ContextPinStore();
    this.multiReviewer = new MultiPerspectiveReviewer(options.modelInvoker);

    this.pipeline = createBrainPipeline({
      storage,
      dispatchFollowUp: options.dispatchFollowUp,
    });
    this.pipeline.registerProcessor(createInputSanitizerProcessor());
    this.pipeline.registerProcessor(createDanglingToolRepairProcessor());
    this.pipeline.registerProcessor(createToolOutputBudgetProcessor());
    this.pipeline.registerProcessor(createContextPinProcessor(this.contextPins));
    this.pipeline.registerProcessor(createTaskNotesProcessor(this.taskNotes));
    this.pipeline.registerProcessor(createClarifierAndImpactGateProcessor());
    this.pipeline.registerProcessor(createPlaybookRecallProcessor(this.playbooks));
    this.pipeline.registerProcessor(createSemanticRecallProcessor(this.knowledge));
    this.pipeline.registerProcessor(createExpectedReplyProcessor(this.expectedReplies));
    this.pipeline.registerProcessor(createGoalStateProcessor(this.goalStore));
    this.pipeline.registerProcessor(createTaskStateProcessor(this.taskGraph));
    this.pipeline.registerProcessor(
      createStuckDetectorProcessor({
        goalStore: this.goalStore,
        taskGraph: this.taskGraph,
        onStuck: (event) => this.options.onStuckNotice?.(event),
      }),
    );
    this.pipeline.registerProcessor(createObservationalMemoryProcessor(this.observationalMemory, this.workingMemory, this.knowledge));
    this.pipeline.registerProcessor(createFinishRecoveryProcessor());

    this.pipeline.setHooks({
      onBuildPrompt: async (ctx) => {
        if (!this.options.buildPrompt) return undefined;
        const api = this.activeExtensionApi as {
          getActiveTools?: () => string[];
          getThinkingLevel?: () => "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
        } | undefined;
        const ctxTyped = ctx.rawCtx as {
          model?: { id?: string; provider?: string; reasoning?: boolean };
          getThinkingLevel?: () => "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
        } | undefined;
        const built = await this.options.buildPrompt({
          baseSystemPrompt: ctx.systemPrompt,
          baseCwd: ctx.cwd,
          promptText: ctx.prompt || undefined,
          sessionId: ctx.sessionId,
          activeTools: api?.getActiveTools?.(),
          thinkingLevel: ctxTyped?.getThinkingLevel?.() ?? api?.getThinkingLevel?.(),
          model: ctxTyped?.model,
        });
        return {
          systemPrompt: built.systemPrompt,
          ...(built.turnContext
            ? { message: { customType: "app-turn-context", content: built.turnContext, display: false } }
            : {}),
        };
      },
      onBeforeAgentStart: async (ctx) => {
        this.goalActivity.begin(ctx.threadId);
      },
      onHookExecuted: (ev) => {
        this.options.onHookExecuted?.(ev);
      },
      onContextMessages: ({ sessionId, messages }) => {
        if (messages.length > 0) {
          this.historyArchive.recordMessages(sessionId, messages);
        }
      },
      onToolExecutionEnd: ({ sessionId, toolName, args, result, isError }) => {
        const argsObj = args && typeof args === "object" ? (args as Record<string, unknown>) : {};
        const paths: string[] = [];
        for (const key of ["path", "filePath", "file", "source", "destination", "dirPath"]) {
          if (typeof argsObj[key] === "string") paths.push(argsObj[key] as string);
        }
        this.toolReceipts.record({
          sessionId,
          toolName: toolName || "unknown",
          args,
          outputText: typeof result === "string" ? result : JSON.stringify(result ?? ""),
          isError,
          targetPaths: paths,
        });
      },
      onAgentSettled: async (ctx) => {
        await this.handleAgentSettled(ctx);
      },
      onSessionFork: async (ctx) => {
        recordBrainEvent("info", `Session fork initiated (${ctx.sessionId})`, { sessionId: ctx.sessionId });
      },
    });
  }

  private async handleAgentSettled(ctx: {
    sessionId: string;
    threadId: string;
    cwd: string;
    lastAssistantText: string;
    messages: AgentMessage[];
    triggerFollowUp: (prompt: string) => Promise<void>;
  }): Promise<void> {
    const span = startBrainSpan("agentSettled", { sessionId: ctx.sessionId });
    try {
      await this.goalActivity.stop(ctx.threadId);
      const lastAssistant = [...ctx.messages]
        .reverse()
        .find((m) => (m as { role?: unknown } | undefined)?.role === "assistant") as
        | { stopReason?: unknown }
        | undefined;
      if (lastAssistant?.stopReason === "error" || lastAssistant?.stopReason === "aborted") {
        return;
      }
      const goal = this.goalStore.getObjective(ctx.threadId);

      // Run completion scorers first when a goal is active (or scorers demand verification)
      if (goal?.status === "active") {
        const completion = await this.taskCompletion.evaluate({
          sessionId: ctx.sessionId,
          threadId: ctx.threadId,
          cwd: ctx.cwd,
          objective: goal.objective,
          lastAssistantText: ctx.lastAssistantText,
          messages: ctx.messages,
        });
        if (!completion.complete && completion.feedback) {
          recordBrainEvent("info", "Task completion gate requested continuation", { sessionId: ctx.sessionId });
          await ctx.triggerFollowUp(completion.feedback);
          return;
        }
      }

      const verdict = await this.goalJudge.evaluateTurn({
        sessionId: ctx.sessionId,
        threadId: ctx.threadId,
        cwd: ctx.cwd,
        lastAssistantText: ctx.lastAssistantText,
        lastUserMessage: extractLastUserText(ctx.messages),
      });

      if (verdict.evaluated && verdict.kind !== "superseded") {
        const updatedGoal = this.goalStore.getObjective(ctx.threadId);
        this.options.onGoalEvent?.({
          sessionId: ctx.sessionId,
          goal: updatedGoal ? toGoalView(updatedGoal) : null,
        });
        if (verdict.kind === "judged" && verdict.shouldContinue && verdict.feedbackPrompt) {
          recordBrainEvent("info", `Goal judge continuing (${updatedGoal?.runsUsed ?? 0}/${updatedGoal?.maxRuns ?? 0})`, {
            sessionId: ctx.sessionId,
          });
          await ctx.triggerFollowUp(verdict.feedbackPrompt);
          return;
        }
      }

      const lastUserText = extractLastUserText(ctx.messages) ?? "";
      const criticVerdict = await this.criticGate.evaluate({
        sessionId: ctx.sessionId,
        threadId: ctx.threadId,
        runId: `critic-${Date.now().toString(36)}`,
        cwd: ctx.cwd,
        objective: goal?.objective,
        lastUserMessage: lastUserText,
        lastAssistantText: ctx.lastAssistantText,
        messages: ctx.messages,
      });
      if (criticVerdict.evaluated && goal?.status === "active") {
        this.options.onCriticVerdict?.({
          sessionId: ctx.sessionId,
          verdict: {
            score: criticVerdict.score,
            passed: criticVerdict.passed,
            ...(criticVerdict.critique ? { reason: criticVerdict.critique } : {}),
            missingChecks: criticVerdict.missingChecks,
            evaluatedAt: Date.now(),
          },
        });
      }

      const usedTools: string[] = [];
      for (const msg of ctx.messages.slice(-16)) {
        const rec = msg as { role?: unknown; toolName?: unknown };
        if (rec.role === "toolResult" && typeof rec.toolName === "string") {
          usedTools.push(rec.toolName);
        }
      }
      const wmSnap = getWorkingMemorySnapshot(ctx.cwd);
      const lastVerif = wmSnap.verifications[wmSnap.verifications.length - 1];
      const hasFreshPassingVerif = Boolean(lastVerif?.ok && !isVerificationStale(wmSnap, lastVerif));

      if (criticVerdict.evaluated && !criticVerdict.passed && criticVerdict.missingChecks.length > 0) {
        void this.playbooks.recordOutcome({
          sessionId: ctx.sessionId,
          threadId: ctx.threadId,
          runId: `pb-fail-${Date.now().toString(36)}`,
          cwd: ctx.cwd,
          taskPrompt: goal?.objective || lastUserText,
          toolsUsed: usedTools,
          passed: false,
          failureLesson: criticVerdict.missingChecks.join("; "),
        }).catch(() => undefined);
        // Only auto-retrigger followUp loops inside explicit autonomous /goal runs;
        // normal interactive sessions settle cleanly without unexpected self-restarts.
        if (goal?.status === "active") {
          await ctx.triggerFollowUp(
            `Self-critic check flagged missing verification before completion:\n- ${criticVerdict.missingChecks.join("\n- ")}`,
          );
          return;
        }
      }

      if (usedTools.length > 0 && (criticVerdict.passed || hasFreshPassingVerif)) {
        this.criticGate.resetRetryBudget(ctx.threadId);
        void this.playbooks.recordOutcome({
          sessionId: ctx.sessionId,
          threadId: ctx.threadId,
          runId: `pb-win-${Date.now().toString(36)}`,
          cwd: ctx.cwd,
          taskPrompt: goal?.objective || lastUserText,
          toolsUsed: usedTools,
          passed: true,
          ...(hasFreshPassingVerif && lastVerif ? { verificationCmd: lastVerif.tool } : {}),
        }).catch(() => undefined);
      }

      if (
        this.options.onSessionTitle &&
        !this.titledSessions.has(ctx.sessionId) &&
        !this.titlingInFlight.has(ctx.sessionId) &&
        (lastUserText.trim().length > 0 || ctx.lastAssistantText.trim().length > 0) &&
        (this.options.shouldAutoTitleSession?.(ctx.sessionId) ?? true)
      ) {
        this.titlingInFlight.add(ctx.sessionId);
        void generateSessionTitle({
          userText: lastUserText,
          assistantText: ctx.lastAssistantText,
          toolsUsed: usedTools,
          cwd: ctx.cwd,
          modelInvoker: this.options.modelInvoker,
        })
          .then((title) => {
            if (!title) return;
            if (this.options.shouldAutoTitleSession && !this.options.shouldAutoTitleSession(ctx.sessionId)) {
              this.titledSessions.add(ctx.sessionId);
              return;
            }
            this.titledSessions.add(ctx.sessionId);
            this.options.onSessionTitle?.({ sessionId: ctx.sessionId, title });
          })
          .catch(() => undefined)
          .finally(() => {
            this.titlingInFlight.delete(ctx.sessionId);
          });
      }
    } finally {
      span.end();
    }
  }

  setMode(threadId: string, mode: BrainAgentMode, ninsorAgent?: ExtensionAPI): void {
    this.threadModes.set(threadId, mode);
    if (ninsorAgent) applyBrainModeToExtension(ninsorAgent, mode);
  }

  getMode(threadId: string): BrainAgentMode {
    return this.threadModes.get(threadId) ?? "build";
  }

  registerExtension(ninsorAgent: ExtensionAPI, baseCwd: string): void {
    this.activeExtensionApi = ninsorAgent;
    (this.pipeline as unknown as { attach: (p: ExtensionAPI, cwd: string) => void }).attach(ninsorAgent, baseCwd);
    registerTaskGraphTools(ninsorAgent, this.taskGraph);
    registerPlanWorkflowTools(ninsorAgent, this.planWorkflow, baseCwd, this.options.onPlanSubmitted);
    registerCodeModeTools(ninsorAgent, baseCwd);

    registerGuardedTool(ninsorAgent, {
      name: "goalManage",
      label: "Manage durable autonomous goal",
      description: "Create, inspect, pause, resume, complete, or clear a durable autonomous goal for the current thread.",
      access: "write",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["get", "create", "pause", "resume", "clear"] },
          objective: { type: "string" },
          maxRuns: { type: "number" },
          reason: { type: "string" },
        },
        required: ["action"],
      },
      execute: async (_id, params, _signal, _onUpdate, ctx) => {
        const sid = (ctx as { sessionManager?: { getSessionId?: () => string } } | undefined)?.sessionManager?.getSessionId?.() ?? "default";
        const action = String(params.action);
        if (action === "get") {
          const g = this.goalStore.getObjective(sid);
          return { content: [{ type: "text", text: JSON.stringify(g ? toGoalView(g) : null, null, 2) }], details: { ok: true } };
        }
        if (action === "create") {
          const entry = await this.goalStore.setObjective(sid, {
            objective: String(params.objective ?? ""),
            maxRuns: typeof params.maxRuns === "number" ? params.maxRuns : undefined,
          });
          const view = toGoalView(entry.value);
          this.options.onGoalEvent?.({ sessionId: sid, goal: view });
          return { content: [{ type: "text", text: JSON.stringify(view, null, 2) }], details: { ok: true, goal: view } };
        }
        if (action === "pause") {
          const g = await this.goalStore.pauseObjective(sid, typeof params.reason === "string" ? params.reason : undefined);
          const view = g ? toGoalView(g) : null;
          this.options.onGoalEvent?.({ sessionId: sid, goal: view });
          return { content: [{ type: "text", text: JSON.stringify(view, null, 2) }], details: { ok: true } };
        }
        if (action === "resume") {
          const g = await this.goalStore.resumeObjective(sid, {
            maxRuns: typeof params.maxRuns === "number" ? params.maxRuns : undefined,
          });
          const view = g ? toGoalView(g) : null;
          this.options.onGoalEvent?.({ sessionId: sid, goal: view });
          return { content: [{ type: "text", text: JSON.stringify(view, null, 2) }], details: { ok: true } };
        }
        await this.goalStore.clearObjective(sid);
        this.options.onGoalEvent?.({ sessionId: sid, goal: null });
        return { content: [{ type: "text", text: "Goal cleared." }], details: { ok: true } };
      },
    });

    registerGuardedTool(ninsorAgent, {
      name: "workingMemoryUpdate",
      label: "Update durable working memory",
      description: "Persist active project overview, current focus, or durable notes across session turns.",
      access: "write",
      parameters: {
        type: "object",
        properties: {
          projectOverview: { type: "string" },
          activeFocus: { type: "string" },
          appendNote: { type: "string" },
        },
      },
      execute: async (_id, params, _signal, _onUpdate, ctx) => {
        const sid = (ctx as { sessionManager?: { getSessionId?: () => string } } | undefined)?.sessionManager?.getSessionId?.() ?? "default";
        const updated = await this.workingMemory.update(sid, {
          ...(typeof params.projectOverview === "string" ? { projectOverview: params.projectOverview } : {}),
          ...(typeof params.activeFocus === "string" ? { activeFocus: params.activeFocus } : {}),
          ...(typeof params.appendNote === "string" ? { appendNote: params.appendNote } : {}),
        });
        return { content: [{ type: "text", text: JSON.stringify(updated, null, 2) }], details: { ok: true } };
      },
    });

    registerGuardedTool(ninsorAgent, {
      name: "knowledgeManage",
      label: "Manage scoped knowledge graph",
      description:
        "Save verified (with sourceUrl) or inferred knowledge nodes, recall hybrid semantic knowledge, inspect wikilink connections, or run Letta-style /dream consolidation.",
      access: "write",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["save_verified", "save_inferred", "recall", "graph", "dream"] },
          scope: { type: "string", enum: ["user", "workspace"] },
          title: { type: "string" },
          slug: { type: "string" },
          body: { type: "string" },
          sourceUrl: { type: "string" },
          confidence: { type: "number" },
          tags: { type: "array", items: { type: "string" } },
          query: { type: "string" },
          limit: { type: "number" },
        },
        required: ["action"],
      },
      execute: async (_id, params, _signal, _onUpdate, ctx) => {
        const activeCwd = (ctx as { cwd?: string } | undefined)?.cwd || baseCwd;
        const sid = (ctx as { sessionManager?: { getSessionId?: () => string } } | undefined)?.sessionManager?.getSessionId?.() ?? "default";
        const wsScope = normalizeWorkspaceScope(activeCwd);
        const scopeKey = params.scope === "user" ? "user" : wsScope;
        const action = String(params.action);

        if (action === "save_verified" || action === "save_inferred") {
          const title = String(params.title ?? "").trim();
          const body = String(params.body ?? "").trim();
          if (!title || !body) throw new Error("knowledgeManage save requires both 'title' and 'body'.");
          const saved = await this.knowledge.upsertKnowledge({
            scopeKey,
            slug: typeof params.slug === "string" ? params.slug : undefined,
            title,
            origin: action === "save_verified" ? "verified" : "inferred",
            sourceUrl: typeof params.sourceUrl === "string" ? params.sourceUrl : undefined,
            confidence: typeof params.confidence === "number" ? params.confidence : undefined,
            body,
            tags: Array.isArray(params.tags) ? params.tags.map(String) : undefined,
          });
          return { content: [{ type: "text", text: JSON.stringify(saved, null, 2) }], details: { ok: true } };
        }

        if (action === "recall") {
          const query = String(params.query ?? "").trim();
          if (!query) throw new Error("knowledgeManage recall requires 'query'.");
          const hits = this.knowledge.recallHybrid(["user", wsScope], query, typeof params.limit === "number" ? params.limit : 6);
          return {
            content: [{ type: "text", text: this.knowledge.formatRecalledXml(hits) || "No matching knowledge nodes." }],
            details: { ok: true, count: hits.length, hits },
          };
        }

        if (action === "graph") {
          const slug = String(params.slug ?? "").trim();
          if (!slug) throw new Error("knowledgeManage graph requires 'slug'.");
          const connected = this.knowledge.getConnectedGraph(scopeKey, slug);
          return { content: [{ type: "text", text: JSON.stringify(connected, null, 2) }], details: { ok: true } };
        }

        const report = await runMemoryReflectionConsolidation({
          knowledge: this.knowledge,
          omStore: this.options.storage.observationalMemory,
          workingMemory: this.workingMemory,
          cwd: activeCwd,
          threadId: sid,
          sessionId: sid,
          modelInvoker: this.options.modelInvoker,
        });
        return { content: [{ type: "text", text: JSON.stringify(report, null, 2) }], details: { ok: true, report } };
      },
    });

    const api = ninsorAgent as unknown as {
      registerCommand?: (name: string, def: { description: string; handler: (args: string, ctx?: unknown) => Promise<unknown> | unknown }) => void;
    };
    api.registerCommand?.("dream", {
      description: "Consolidate scoped memories, OM observations, and lessons into the durable knowledge graph.",
      handler: async (_args, ctx) => {
        const activeCwd = (ctx as { cwd?: string } | undefined)?.cwd || baseCwd;
        const sid = (ctx as { sessionManager?: { getSessionId?: () => string } } | undefined)?.sessionManager?.getSessionId?.() ?? "default";
        const report = await runMemoryReflectionConsolidation({
          knowledge: this.knowledge,
          omStore: this.options.storage.observationalMemory,
          workingMemory: this.workingMemory,
          cwd: activeCwd,
          threadId: sid,
          sessionId: sid,
          modelInvoker: this.options.modelInvoker,
        });
        return `Dream consolidation finished: scanned ${report.scannedFiles} memory files, consolidated ${report.consolidatedNodes} knowledge nodes, indexed ${report.omVectorsIndexed} OM digests.`;
      },
    });
  }

  async notifyWatchUpdate(
    threadId: string,
    label: string,
    status: string,
    summary: string,
  ): Promise<void> {
    await this.signalLane.sendSignal({
      threadId,
      category: "reactive",
      transient: true,
      tagName: "watchMonitorUpdate",
      contents: summary,
      metadata: { label, status },
    });
    if (this.options.dispatchFollowUp) {
      await this.options.dispatchFollowUp(threadId, `[Monitor Update: ${label} (${status})] ${summary}`);
    }
  }

  async bootRecover(): Promise<void> {
    await this.backgroundTasks.adoptOrphanTasksOnBoot();
  }

  disposeSession(sessionId: string, threadId = sessionId): void {
    this.titledSessions.delete(sessionId);
    this.titlingInFlight.delete(sessionId);
    this.taskNotes.clearThread(threadId);
    this.historyArchive.clearThread(threadId);
    this.toolReceipts.clearSession(sessionId);
    this.delegationLedger.clearSession(sessionId);
  }

  dispose(): void {
    this.backgroundTasks.dispose();
    this.schedules.dispose();
    this.taskNotes.dispose();
    this.historyArchive.dispose();
    this.toolReceipts.dispose();
    this.delegationLedger.dispose();
  }
}
