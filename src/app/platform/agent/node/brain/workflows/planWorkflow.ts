/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/tools/builtin/submit-plan.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { brainDir, type ThreadStateStore, type WorkflowJournalStore } from "@app/storage";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { PlanApprovalBridge } from "../controller/planApproval";
import type { SignalLane } from "../signals/signalLane";
import { isWithinRoot, resolveToolPath } from "../../tools/fs/workspace/paths";
import { registerGuardedTool } from "../../tools/common/toolSafety";
import { createWorkflowStep, DurableWorkflow } from "./workflowEngine";

export const PENDING_PLAN_SLOT_KEY = "pendingPlanWorkflow";
export const PLAN_APPROVAL_WORKFLOW_ID = "plan-approval";

export type PlanDecision = "approved" | "revise" | "rejected";

export interface PlanSubmitInput {
  threadId: string;
  baseCwd: string;
  title?: string;
  summary?: string;
  planFile?: string;
  markdown?: string;
}

export interface PlanResumeInput {
  decision: PlanDecision;
  feedback?: string;
}

export interface PendingPlanRecord {
  runId: string;
  threadId: string;
  title: string;
  summary?: string;
  planFile: string;
  markdown: string;
  submittedAt: number;
}

export interface PlanWorkflowResult {
  decision: PlanDecision;
  title: string;
  planFile: string;
  markdown: string;
  feedback?: string;
  goalId?: string;
}

interface PlanWorkflowState extends Record<string, unknown> {
  decision?: PlanDecision;
  feedback?: string;
}

function defaultPlanPath(threadId?: string): string {
  return join(brainDir(threadId), "implementation_plan.md");
}

function defaultMetaPath(threadId?: string): string {
  return join(brainDir(threadId), "planMeta.json");
}

function resolveThreadId(ctx: unknown): string {
  const rec = ctx as { sessionManager?: { getSessionId?: () => string }; sessionId?: string } | undefined;
  return rec?.sessionManager?.getSessionId?.() ?? rec?.sessionId ?? "default";
}

export class PlanApprovalManager {
  constructor(
    private readonly journal: WorkflowJournalStore,
    private readonly threadStore: ThreadStateStore,
    private readonly planApproval: PlanApprovalBridge,
    private readonly signalLane: SignalLane,
  ) {}

  private buildWorkflow() {
    return new DurableWorkflow<PlanSubmitInput, unknown, PlanWorkflowState>(
      PLAN_APPROVAL_WORKFLOW_ID,
      this.journal,
    )
      .then(
        createWorkflowStep<
          PlanSubmitInput,
          { title: string; summary?: string; planFile: string; markdown: string; baseCwd: string; threadId: string },
          PlanWorkflowState
        >({
          id: "validate",
          execute: async ({ inputData }) => {
            const targetPath = inputData.planFile?.trim()
              ? resolveToolPath(inputData.baseCwd, inputData.planFile)
              : defaultPlanPath(inputData.threadId);

            if (
              !isWithinRoot(inputData.baseCwd, targetPath) &&
              !isWithinRoot(brainDir(inputData.threadId), targetPath)
            ) {
              throw new Error(`Plan file path escapes workspace boundary: ${targetPath}`);
            }

            let markdown = inputData.markdown?.trim() ?? "";
            if (!markdown) {
              if (!existsSync(targetPath)) {
                throw new Error(`Plan file does not exist and no markdown content was provided: ${targetPath}`);
              }
              markdown = (await readFile(targetPath, "utf8")).trim();
            }
            if (!markdown) {
              throw new Error("Implementation plan markdown cannot be empty.");
            }

            const title =
              inputData.title?.trim() ||
              markdown
                .split(/\r?\n/u)[0]
                ?.replace(/^#+\s*/, "")
                .trim() ||
              "Implementation Plan";

            const canonicalPlan = defaultPlanPath(inputData.threadId);
            const workflowDir = brainDir(inputData.threadId);
            await mkdir(workflowDir, { recursive: true });
            await writeFile(canonicalPlan, `${markdown}\n`, "utf8");
            if (targetPath !== canonicalPlan) {
              await writeFile(targetPath, `${markdown}\n`, "utf8");
            }
            await writeFile(
              defaultMetaPath(inputData.threadId),
              `${JSON.stringify(
                {
                  title,
                  summary: inputData.summary?.trim() || undefined,
                  approved: false,
                  updatedAt: new Date().toISOString(),
                  chars: markdown.length,
                },
                null,
                2,
              )}\n`,
              "utf8",
            );

            return {
              title,
              ...(inputData.summary?.trim() ? { summary: inputData.summary.trim() } : {}),
              planFile: targetPath,
              markdown,
              baseCwd: inputData.baseCwd,
              threadId: inputData.threadId,
            };
          },
        }),
      )
      .then(
        createWorkflowStep<
          unknown,
          PlanWorkflowResult,
          PlanWorkflowState,
          PlanResumeInput
        >({
          id: "awaitApproval",
          execute: async ({ runId, getStepResult, resumeData, suspend, setState }) => {
            const validated = getStepResult<{
              title: string;
              summary?: string;
              planFile: string;
              markdown: string;
              baseCwd: string;
              threadId: string;
            }>("validate");
            if (!validated) {
              throw new Error("Missing validated plan step output.");
            }

            const activeResume = resumeData;
            if (!activeResume) {
              const pending: PendingPlanRecord = {
                runId,
                threadId: validated.threadId,
                title: validated.title,
                ...(validated.summary ? { summary: validated.summary } : {}),
                planFile: validated.planFile,
                markdown: validated.markdown,
                submittedAt: Date.now(),
              };
              await this.threadStore.setState(validated.threadId, PENDING_PLAN_SLOT_KEY, pending);
              return suspend({
                type: "planApproval",
                runId,
                threadId: validated.threadId,
                title: validated.title,
                summary: validated.summary,
                planFile: validated.planFile,
                markdown: validated.markdown,
              });
            }

            setState({ decision: activeResume.decision, feedback: activeResume.feedback });
            await this.threadStore.deleteState(validated.threadId, PENDING_PLAN_SLOT_KEY);

            if (activeResume.decision === "approved") {
              const metaFile = defaultMetaPath(validated.threadId);
              if (existsSync(metaFile)) {
                try {
                  const meta = JSON.parse(await readFile(metaFile, "utf8")) as Record<string, unknown>;
                  await writeFile(
                    metaFile,
                    `${JSON.stringify({ ...meta, approved: true, approvedAt: new Date().toISOString() }, null, 2)}\n`,
                    "utf8",
                  );
                } catch {
                  // Ignore metadata sync write failures
                }
              }
              const { goal } = await this.planApproval.onPlanApproved({
                threadId: validated.threadId,
                planTitle: validated.title,
                planText: validated.markdown,
                startAsGoal: true,
              });
              return {
                decision: "approved",
                title: validated.title,
                planFile: validated.planFile,
                markdown: validated.markdown,
                ...(goal ? { goalId: goal.id } : {}),
              };
            }

            if (activeResume.decision === "revise") {
              const feedback = activeResume.feedback?.trim() || "Revise the implementation plan.";
              await this.signalLane.sendSignal({
                threadId: validated.threadId,
                category: "reactive",
                transient: false,
                tagName: "planRevisionRequested",
                contents: `The user requested revisions to "${validated.title}":\n${feedback}`,
              });
              return {
                decision: "revise",
                title: validated.title,
                planFile: validated.planFile,
                markdown: validated.markdown,
                feedback,
              };
            }

            await this.signalLane.sendSignal({
              threadId: validated.threadId,
              category: "reactive",
              transient: true,
              tagName: "planRejected",
              contents: `The user rejected "${validated.title}". Pause plan edits and await further instructions.`,
            });
            return {
              decision: "rejected",
              title: validated.title,
              planFile: validated.planFile,
              markdown: validated.markdown,
              ...(activeResume.feedback ? { feedback: activeResume.feedback } : {}),
            };
          },
        }),
      );
  }

  getPendingPlan(threadId: string): PendingPlanRecord | null {
    const entry = this.threadStore.getState<PendingPlanRecord>(threadId, PENDING_PLAN_SLOT_KEY);
    return entry?.value ?? null;
  }

  async submitPlan(input: PlanSubmitInput): Promise<{ runId: string; status: "suspended"; pending: PendingPlanRecord }> {
    const wf = this.buildWorkflow();
    const res = await wf.start({
      threadId: input.threadId,
      inputData: input,
      initialState: {} as PlanWorkflowState,
    });
    if (res.status !== "suspended") {
      const reason = res.status === "failed" ? res.error : `Unexpected plan workflow status: ${res.status}`;
      throw new Error(reason);
    }
    const pending = this.getPendingPlan(input.threadId);
    if (!pending) {
      throw new Error("Submitted plan suspended without persisting pending record.");
    }
    return { runId: res.runId, status: "suspended", pending };
  }

  async resumePlan(runId: string, resumeData: PlanResumeInput): Promise<PlanWorkflowResult> {
    const wf = this.buildWorkflow();
    const res = await wf.resume({ runId, resumeData });
    if (res.status !== "success") {
      const reason = res.status === "failed" ? res.error : `Unexpected plan resume status: ${res.status}`;
      throw new Error(reason);
    }
    return res.result;
  }

  async resumeLatestForThread(threadId: string, resumeData: PlanResumeInput): Promise<PlanWorkflowResult | null> {
    const pending = this.getPendingPlan(threadId);
    if (!pending) return null;
    return this.resumePlan(pending.runId, resumeData);
  }
}

export function registerPlanWorkflowTools(
  ninsorAgent: ExtensionAPI,
  manager: PlanApprovalManager,
  baseCwd: string,
  onPlanSubmitted?: (pending: PendingPlanRecord) => void,
): void {
  registerGuardedTool(ninsorAgent, {
    name: "submitPlan",
    label: "Submit implementation plan for durable approval",
    description:
      "Validate and persist an implementation plan inside the workspace, then suspend the durable approval workflow until the user approves, revises, or rejects it.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short plan title" },
        summary: { type: "string", description: "Concise overview of architecture, impacted files, and verification steps" },
        planFile: { type: "string", description: "Optional workspace-relative path to a markdown plan file" },
        markdown: { type: "string", description: "Full Markdown implementation plan content (optional if planFile already exists)" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const threadId = resolveThreadId(ctx);
      const cwd = (ctx as { cwd?: string } | undefined)?.cwd || baseCwd;
      const result = await manager.submitPlan({
        threadId,
        baseCwd: cwd,
        ...(typeof params.title === "string" ? { title: params.title } : {}),
        ...(typeof params.summary === "string" ? { summary: params.summary } : {}),
        ...(typeof params.planFile === "string" ? { planFile: params.planFile } : {}),
        ...(typeof params.markdown === "string" ? { markdown: params.markdown } : {}),
      });
      onPlanSubmitted?.(result.pending);
      return {
        content: [
          {
            type: "text",
            text: `Submitted plan "${result.pending.title}" (${result.pending.planFile}) [workflow run: ${result.runId}]. Awaiting user approval before code edits.`,
          },
        ],
        details: {
          ok: true,
          status: "awaitingApproval",
          ...result.pending,
        },
      };
    },
  });
}
