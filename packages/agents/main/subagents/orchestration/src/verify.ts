/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getWorkingMemorySnapshot, isVerificationStale } from "../../../../../../src/app/code/electronMain/host/context/sessionTracker";
import { isWithinRoot, resolveActiveCwd, resolveToolPath } from "../../../../tools/src/fs/workspace/paths";
import { runToolchainCommand } from "../../../../tools/src/toolchain/build/exec";
import { registerGuardedTool } from "../../../../tools/src/common/toolSafety";
import { runAutonomousAppVerification } from "./appVerify";

const UI_FILE_RE = /\.(tsx|jsx|css|scss|html|vue|svelte)$/i;

interface GateCheckResult {
  command: string;
  exitCode: number;
  passed: boolean;
  output: string;
}

function splitGateCommand(raw: string): { cmd: string; args: string[] } {
  const tokens = raw.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? [];
  const cleaned = tokens.map((token) =>
    (token.startsWith("\"") && token.endsWith("\"")) || (token.startsWith("'") && token.endsWith("'"))
      ? token.slice(1, -1)
      : token,
  );
  return { cmd: cleaned[0] ?? "", args: cleaned.slice(1) };
}

export function registerVerificationTools(pi: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(pi, {
    name: "ctxCompact",
    label: "Compact Context",
    description: "Compact active conversation context when usage approaches limits, preserving summaries.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        instructions: { type: "string", description: "Optional custom compaction focus instructions" },
        thresholdPct: { type: "number", description: "Only compact if context usage percentage >= thresholdPct" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const extCtx = ctx as {
        getContextUsage?: () => { percent?: number | null; tokens?: number | null; contextWindow?: number } | undefined;
        compact?: (options?: { customInstructions?: string }) => Promise<void> | void;
      } | undefined;
      const usage = extCtx?.getContextUsage?.();
      const usagePct = typeof usage?.percent === "number" ? usage.percent : null;
      const thresholdPct = typeof params.thresholdPct === "number" ? params.thresholdPct : undefined;

      if (thresholdPct !== undefined && usagePct !== null && usagePct < thresholdPct) {
        return {
          content: [{ type: "text", text: `Context usage (${usagePct.toFixed(1)}%) is below threshold (${thresholdPct}%).` }],
          details: { ok: true, compacted: false, usagePct },
        };
      }

      if (typeof extCtx?.compact !== "function") {
        return {
          content: [{ type: "text", text: "Context compaction API is unavailable in current extension context." }],
          details: { ok: true, compacted: false, usagePct, available: false },
        };
      }

      const customInstructions =
        typeof params.instructions === "string" && params.instructions.trim()
          ? params.instructions.trim()
          : undefined;
      await Promise.resolve(extCtx.compact(customInstructions ? { customInstructions } : undefined));
      return {
        content: [{ type: "text", text: "Triggered context compaction." }],
        details: { ok: true, compacted: true, usagePct },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "verifyGate",
    label: "Verification Gate",
    description: "Check working-memory verification status and optionally execute explicit workspace verification commands before claiming completion.",
    access: "exec",
    parameters: {
      type: "object",
      properties: {
        cwd: { type: "string", description: "Workspace directory relative to project root" },
        commands: { type: "array", items: { type: "string" }, description: "Optional explicit verification commands to run" },
        previewUrl: { type: "string", description: "Optional local UI preview URL to inspect with browserSubagent when UI files changed" },
        electronEntry: { type: "string", description: "Optional relative Electron main entry (e.g. dist/main/index.js) for isolated Playwright UI and theme verification" },
        checkThemes: { type: "boolean", description: "When verifying electronEntry, verify both Day (light) and Dark theme contrast" },
        agentDisabled: { type: "boolean", description: "When verifying electronEntry, test standalone mode with APP_AGENT_DISABLED=1" },
        verificationGoal: { type: "string", description: "Optional interactive verification goal for previewUrl" },
        requireChecks: { type: "boolean", description: "If true, fail when edited files lack a passing verification receipt" },
      },
    },
    execute: async (_id, params, signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const targetCwd = resolveToolPath(activeCwd, params.cwd);
      if (!isWithinRoot(activeCwd, targetCwd)) {
        const msg = `verifyGate cwd escapes workspace root: ${targetCwd}`;
        return {
          content: [{ type: "text", text: msg }],
          details: { ok: false, passed: false, error: msg, checks: [] },
        };
      }

      const commands = Array.isArray(params.commands)
        ? params.commands.filter((c): c is string => typeof c === "string" && c.trim().length > 0)
        : [];
      const checks: GateCheckResult[] = [];

      for (const rawCmd of commands) {
        const { cmd, args } = splitGateCommand(rawCmd.trim());
        if (!cmd) continue;
        const res = await runToolchainCommand(cmd, args, targetCwd, 120_000, signal);
        checks.push({
          command: rawCmd.trim(),
          exitCode: res.exitCode,
          passed: res.exitCode === 0,
          output: `${res.stdout}\n${res.stderr}`.trim().slice(0, 1000),
        });
      }

      const mem = getWorkingMemorySnapshot(targetCwd);
      const previewUrl = typeof params.previewUrl === "string" ? params.previewUrl.trim() : "";
      const electronEntry = typeof params.electronEntry === "string" ? params.electronEntry.trim() : "";
      const checkThemes = params.checkThemes === true;
      const agentDisabled = params.agentDisabled === true;
      const verificationGoal = typeof params.verificationGoal === "string" ? params.verificationGoal.trim() : undefined;
      const hasEditedUiFiles = mem.editedFiles.some((f) => UI_FILE_RE.test(f));
      if ((previewUrl && (hasEditedUiFiles || commands.length === 0)) || electronEntry) {
        const appReport = await runAutonomousAppVerification(
          {
            cwd: targetCwd,
            ...(previewUrl ? { previewUrl } : {}),
            ...(electronEntry ? { electronEntry } : {}),
            ...(checkThemes ? { checkThemes: true } : {}),
            ...(agentDisabled ? { agentDisabled: true } : {}),
            ...(verificationGoal ? { goal: verificationGoal } : {}),
          },
          signal,
        );
        for (const item of appReport.checks) {
          checks.push({
            command: item.name,
            exitCode: item.passed ? 0 : 1,
            passed: item.passed,
            output: item.detail.slice(0, 1000),
          });
        }
      }

      const lastVerification = mem.verifications[mem.verifications.length - 1];
      const staleVerification = isVerificationStale(mem, lastVerification);
      const hasFailedReceipt = Boolean(lastVerification && !lastVerification.ok);
      const requireChecks = Boolean(params.requireChecks);
      const missingRequiredReceipt =
        requireChecks &&
        commands.length === 0 &&
        !previewUrl &&
        !electronEntry &&
        mem.editedFiles.length > 0 &&
        (!lastVerification?.ok || staleVerification);

      const commandsPassed = checks.every((c) => c.passed);
      const passed = checks.length > 0
        ? commandsPassed
        : !hasFailedReceipt && !missingRequiredReceipt;

      const summaryLines = [
        `Verification gate: ${passed ? "PASS" : "FAIL"}`,
        `Edited files tracked: ${mem.editedFiles.length}`,
        `Recorded verifications: ${mem.verifications.length}`,
        ...(lastVerification ? [`Latest receipt (${lastVerification.tool}): ${lastVerification.ok ? "PASS" : "FAIL"}`] : []),
        ...checks.map((c) => `- [${c.passed ? "PASS" : `FAIL(${c.exitCode})`}] ${c.command}`),
      ];

      return {
        content: [{ type: "text", text: summaryLines.join("\n") }],
        details: {
          ok: passed,
          passed,
          editedFilesCount: mem.editedFiles.length,
          verificationsCount: mem.verifications.length,
          checks,
        },
      };
    },
  });
}
