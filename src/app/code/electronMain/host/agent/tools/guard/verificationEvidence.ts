/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { basename, isAbsolute, relative, resolve } from "node:path";

export const DEDICATED_VERIFICATION_TOOLS = new Set([
  "astTypecheck",
  "testRun",
  "lintCheck",
  "buildRun",
  "verifyGate",
  "covRead",
]);

export const SHELL_OR_EXECUTION_TOOLS = new Set([
  "bash",
  "powershell",
  "pwsh",
  "executionSubagent",
]);

export interface VerificationEvidenceInput {
  toolName: string;
  input: unknown;
  details?: unknown;
  content?: unknown;
  isError: boolean;
  activeCwd: string;
}

export interface VerificationClassification {
  isVerification: boolean;
  ok: boolean;
  target?: string;
  summary?: string;
  rejectionReason?: string;
}

interface ParsedToken {
  text: string;
  quoted: boolean;
}

type SegmentOperator = ";" | "&&" | "||" | "|" | "&" | "newline" | "eof";

interface CommandSegment {
  tokens: ParsedToken[];
  followedBy: SegmentOperator;
}

const DIRECT_VERIFICATION_BINARIES = new Set([
  "vitest",
  "jest",
  "pytest",
  "py.test",
  "mocha",
  "ava",
  "tap",
  "tsc",
  "vue-tsc",
  "eslint",
  "oxlint",
  "biome",
  "stylelint",
  "mypy",
  "pyright",
  "ctest",
  "phpunit",
  "rspec",
  "playwright",
  "cypress",
]);

const NON_VERIFICATION_PRINTERS = new Set([
  "echo",
  "printf",
  "write-output",
  "write-host",
  "write-information",
  "out-string",
  "true",
  ":",
]);

const PACKAGE_MANAGERS = new Set(["npm", "pnpm", "yarn", "bun"]);
const PACKAGE_EXECUTORS = new Set(["npx", "pnpx", "bunx"]);
const VERIFICATION_SCRIPT_RE = /^(?:test|tests|unit|integration|e2e|vitest|jest|pytest|mocha|tsc|typecheck|types|lint|eslint|check|build|verify|ci)(?:[:_-].*)?$/i;

const ENV_ASSIGNMENT_RE = /^[A-Za-z_][A-Za-z0-9_]*=.*/;
const FAILURE_EXIT_TEXT_RE = /\b(?:command timed out|timed out after|command aborted|cancelled|canceled|exit(?:ed)?(?:\s+with)?\s+code\s+[1-9]\d*)\b/i;

function normalizeWorkspacePath(p: string): string {
  const resolved = resolve(p);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

export function isWithinWorkspace(activeCwd: string, candidateCwd: string): boolean {
  const base = normalizeWorkspacePath(activeCwd || ".");
  const target = normalizeWorkspacePath(resolve(activeCwd || ".", candidateCwd));
  const rel = relative(base, target);
  if (rel === "") return true;
  if (rel.startsWith("..") || isAbsolute(rel)) return false;
  return true;
}

function extractInputField(input: unknown, keys: string[]): string | undefined {
  if (!input || typeof input !== "object") return undefined;
  const obj = input as Record<string, unknown>;
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) {
      return val.trim();
    }
  }
  return undefined;
}

function extractTextContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const item of content) {
    if (item && typeof item === "object" && typeof (item as { text?: unknown }).text === "string") {
      parts.push((item as { text: string }).text);
    }
  }
  return parts.join("\n");
}

function splitCommandSegments(raw: string): CommandSegment[] {
  const segments: CommandSegment[] = [];
  let tokens: ParsedToken[] = [];
  let current = "";
  let currentQuoted = false;
  let hasToken = false;
  let quote: "'" | '"' | "`" | null = null;
  let escaped = false;

  const flushToken = (): void => {
    if (!hasToken && current.length === 0) return;
    tokens.push({ text: current, quoted: currentQuoted });
    current = "";
    currentQuoted = false;
    hasToken = false;
  };

  const flushSegment = (op: SegmentOperator): void => {
    flushToken();
    if (tokens.length > 0) {
      segments.push({ tokens, followedBy: op });
      tokens = [];
    }
  };

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    if (escaped) {
      current += ch;
      hasToken = true;
      escaped = false;
      continue;
    }
    if (ch === "\\" && quote !== "'") {
      escaped = true;
      hasToken = true;
      continue;
    }
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      currentQuoted = true;
      hasToken = true;
      continue;
    }
    if (ch === "#" && !hasToken) {
      while (i < raw.length && raw[i] !== "\n") {
        i += 1;
      }
      flushSegment("newline");
      continue;
    }
    if (ch === "\n" || ch === "\r") {
      flushSegment("newline");
      continue;
    }
    if (/\s/.test(ch)) {
      flushToken();
      continue;
    }
    if (ch === ";") {
      flushSegment(";");
      continue;
    }
    if (ch === "&") {
      if (raw[i + 1] === "&") {
        i += 1;
        flushSegment("&&");
      } else {
        flushSegment("&");
      }
      continue;
    }
    if (ch === "|") {
      if (raw[i + 1] === "|") {
        i += 1;
        flushSegment("||");
      } else {
        flushSegment("|");
      }
      continue;
    }
    current += ch;
    hasToken = true;
  }

  flushSegment("eof");
  return segments;
}

function normalizeBinaryName(token: ParsedToken): string {
  const raw = token.text.trim();
  if (!raw) return "";
  if (token.quoted && /\s/.test(raw) && !/[\\/]/.test(raw) && !/\.(?:exe|cmd|bat|ps1)$/i.test(raw)) {
    return "";
  }
  const base = basename(raw.replace(/\\/g, "/"));
  return base.replace(/\.(?:exe|cmd|bat|ps1)$/i, "").toLowerCase();
}

function stripLeadingEnvAssignments(tokens: ParsedToken[]): ParsedToken[] {
  let idx = 0;
  while (idx < tokens.length) {
    const t = tokens[idx]!;
    if (!t.quoted && ENV_ASSIGNMENT_RE.test(t.text)) {
      idx += 1;
      continue;
    }
    if (!t.quoted && (t.text === "env" || t.text === "cross-env")) {
      idx += 1;
      continue;
    }
    break;
  }
  return tokens.slice(idx);
}

function firstNonFlagArg(tokens: ParsedToken[], startIndex: number): string | undefined {
  for (let i = startIndex; i < tokens.length; i++) {
    const t = tokens[i]!.text.trim();
    if (!t || t.startsWith("-")) continue;
    return t;
  }
  return undefined;
}

function isVerificationSegment(tokens: ParsedToken[], depth = 0): boolean {
  if (depth > 2) return false;
  const cleaned = stripLeadingEnvAssignments(tokens);
  if (cleaned.length === 0) return false;

  const headToken = cleaned[0]!;
  const cmd = normalizeBinaryName(headToken);
  if (!cmd || NON_VERIFICATION_PRINTERS.has(cmd)) return false;

  if (DIRECT_VERIFICATION_BINARIES.has(cmd)) {
    return true;
  }

  if (cmd === "prettier") {
    return cleaned.slice(1).some((t) => t.text === "--check" || t.text === "-c");
  }

  if (PACKAGE_MANAGERS.has(cmd)) {
    const sub = firstNonFlagArg(cleaned, 1)?.toLowerCase();
    if (!sub) return false;
    if (sub === "run" || sub === "exec") {
      const subIdx = cleaned.findIndex((t, idx) => idx > 0 && t.text.toLowerCase() === sub);
      const scriptName = firstNonFlagArg(cleaned, subIdx + 1);
      return Boolean(scriptName && VERIFICATION_SCRIPT_RE.test(scriptName));
    }
    return VERIFICATION_SCRIPT_RE.test(sub);
  }

  if (PACKAGE_EXECUTORS.has(cmd)) {
    const pkg = firstNonFlagArg(cleaned, 1);
    if (!pkg) return false;
    const basePkg = pkg.replace(/^@[^/]+\//, "").replace(/@[^@]+$/, "").toLowerCase();
    return DIRECT_VERIFICATION_BINARIES.has(basePkg);
  }

  if (cmd === "cargo" || cmd === "go" || cmd === "dotnet" || cmd === "mvn" || cmd === "gradle" || cmd === "gradlew") {
    const sub = firstNonFlagArg(cleaned, 1)?.toLowerCase();
    return Boolean(sub && /^(?:test|check|clippy|vet|build|verify)$/.test(sub));
  }

  if (cmd === "ruff") {
    const sub = firstNonFlagArg(cleaned, 1)?.toLowerCase();
    return sub === "check";
  }

  if (cmd === "python" || cmd === "python3" || cmd === "py") {
    const idxM = cleaned.findIndex((t, idx) => idx > 0 && t.text === "-m");
    if (idxM >= 0 && cleaned[idxM + 1]) {
      const mod = cleaned[idxM + 1]!.text.toLowerCase();
      return mod === "pytest" || mod === "unittest" || mod === "mypy" || mod === "pyright";
    }
    return false;
  }

  if (cmd === "bash" || cmd === "sh" || cmd === "zsh" || cmd === "pwsh" || cmd === "powershell") {
    const flagIdx = cleaned.findIndex(
      (t, idx) => idx > 0 && (t.text === "-c" || t.text === "-lc" || t.text.toLowerCase() === "-command"),
    );
    if (flagIdx >= 0 && cleaned[flagIdx + 1]) {
      return analyzeShellCommandText(cleaned[flagIdx + 1]!.text, ".", depth + 1).isVerification;
    }
    return false;
  }

  return false;
}

function extractCdTarget(tokens: ParsedToken[]): string | undefined {
  const cleaned = stripLeadingEnvAssignments(tokens);
  if (cleaned.length < 2) return undefined;
  const cmd = normalizeBinaryName(cleaned[0]!);
  if (cmd === "cd" || cmd === "pushd" || cmd === "set-location" || cmd === "sl") {
    return cleaned[1]!.text.trim();
  }
  return undefined;
}

interface ShellCommandAnalysis {
  isVerification: boolean;
  maskedFailure: boolean;
  unrelatedWorkspace: boolean;
  target?: string;
}

function analyzeShellCommandText(
  rawCommand: string,
  activeCwd: string,
  depth = 0,
): ShellCommandAnalysis {
  const segments = splitCommandSegments(rawCommand);
  if (segments.length === 0) {
    return { isVerification: false, maskedFailure: false, unrelatedWorkspace: false };
  }

  let currentCwd = resolve(activeCwd || ".");
  let pipefailEnabled = false;
  let foundVerification = false;
  let maskedFailure = false;
  let target: string | undefined;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    const cleaned = stripLeadingEnvAssignments(seg.tokens);
    if (cleaned.length === 0) continue;

    const head = normalizeBinaryName(cleaned[0]!);
    if (head === "set" && cleaned.some((t) => t.text === "pipefail")) {
      pipefailEnabled = true;
      continue;
    }

    const cdTarget = extractCdTarget(cleaned);
    if (cdTarget) {
      currentCwd = resolve(currentCwd, cdTarget);
      continue;
    }

    if (isVerificationSegment(cleaned, depth)) {
      if (!isWithinWorkspace(activeCwd, currentCwd)) {
        return {
          isVerification: false,
          maskedFailure: false,
          unrelatedWorkspace: true,
        };
      }
      foundVerification = true;
      target = cleaned.map((t) => t.text).join(" ").slice(0, 120);

      const hasMoreSegments = i < segments.length - 1;
      if (seg.followedBy === "||" || seg.followedBy === "&") {
        maskedFailure = true;
      } else if (seg.followedBy === ";" && hasMoreSegments) {
        maskedFailure = true;
      } else if (seg.followedBy === "|" && !pipefailEnabled && hasMoreSegments) {
        maskedFailure = true;
      }
    }
  }

  return {
    isVerification: foundVerification,
    maskedFailure,
    unrelatedWorkspace: false,
    target,
  };
}

function hasProcessFailureEvidence(
  details: unknown,
  content: unknown,
  isError: boolean,
): { failed: boolean; reason?: string } {
  if (isError) {
    return { failed: true, reason: "tool_error" };
  }
  if (details && typeof details === "object") {
    const d = details as Record<string, unknown>;
    if (d.timedOut === true) return { failed: true, reason: "timed_out" };
    if (d.aborted === true || d.cancelled === true || d.canceled === true) {
      return { failed: true, reason: "cancelled" };
    }
    if (typeof d.exitCode === "number" && d.exitCode !== 0) {
      return { failed: true, reason: `exit_code_${d.exitCode}` };
    }
    if (d.ok === false) {
      return { failed: true, reason: "details_not_ok" };
    }
  }
  const text = extractTextContent(content);
  if (text && FAILURE_EXIT_TEXT_RE.test(text)) {
    return { failed: true, reason: "failure_marker_in_output" };
  }
  return { failed: false };
}

export function classifyVerificationEvidence(
  ev: VerificationEvidenceInput,
): VerificationClassification {
  const inputCwd = extractInputField(ev.input, ["cwd"]);
  const detailsCwd = extractInputField(ev.details, ["cwd"]);
  const explicitCwd = inputCwd ?? detailsCwd;
  if (explicitCwd && !isWithinWorkspace(ev.activeCwd, explicitCwd)) {
    return {
      isVerification: false,
      ok: false,
      rejectionReason: "unrelated_workspace",
    };
  }

  const processStatus = hasProcessFailureEvidence(ev.details, ev.content, ev.isError);

  if (DEDICATED_VERIFICATION_TOOLS.has(ev.toolName)) {
    const target = extractInputField(ev.input, ["path", "target"]);
    return {
      isVerification: true,
      ok: !processStatus.failed,
      target,
      summary: processStatus.reason,
    };
  }

  if (ev.toolName === "executionSubagent") {
    const detailsObj = ev.details && typeof ev.details === "object"
      ? (ev.details as { ok?: unknown; steps?: unknown })
      : undefined;
    const steps = Array.isArray(detailsObj?.steps)
      ? (detailsObj.steps as Array<{ command?: unknown; exitCode?: unknown }>)
      : [];
    if (steps.length === 0) {
      return {
        isVerification: false,
        ok: false,
        rejectionReason: "missing_execution_evidence",
      };
    }

    let executedVerificationTarget: string | undefined;
    let allVerifiedStepsPassed = true;
    for (const step of steps) {
      const cmd = typeof step.command === "string" ? step.command : "";
      if (!cmd) continue;
      const analysis = analyzeShellCommandText(cmd, ev.activeCwd);
      if (analysis.isVerification) {
        executedVerificationTarget = analysis.target ?? cmd.slice(0, 120);
        if (analysis.maskedFailure || step.exitCode !== 0) {
          allVerifiedStepsPassed = false;
        }
      }
      if (typeof step.exitCode === "number" && step.exitCode !== 0) {
        allVerifiedStepsPassed = false;
      }
    }

    if (!executedVerificationTarget) {
      return {
        isVerification: false,
        ok: false,
        rejectionReason: "no_verification_step_executed",
      };
    }

    const ok = !processStatus.failed && detailsObj?.ok === true && allVerifiedStepsPassed;
    return {
      isVerification: true,
      ok,
      target: executedVerificationTarget,
      summary: ok ? undefined : processStatus.reason ?? "executionSubagent step failed",
    };
  }

  if (ev.toolName === "bash" || ev.toolName === "powershell" || ev.toolName === "pwsh") {
    const rawCommand = extractInputField(ev.input, ["command", "script"]);
    if (!rawCommand) {
      return { isVerification: false, ok: false, rejectionReason: "empty_command" };
    }
    const analysis = analyzeShellCommandText(rawCommand, ev.activeCwd);
    if (analysis.unrelatedWorkspace) {
      return {
        isVerification: false,
        ok: false,
        rejectionReason: "unrelated_workspace",
      };
    }
    if (!analysis.isVerification) {
      return {
        isVerification: false,
        ok: false,
        rejectionReason: "non_verification_command",
      };
    }
    if (analysis.maskedFailure) {
      return {
        isVerification: true,
        ok: false,
        target: analysis.target,
        summary: "masked_exit_code",
        rejectionReason: "masked_exit_code",
      };
    }
    return {
      isVerification: true,
      ok: !processStatus.failed,
      target: analysis.target,
      summary: processStatus.reason,
    };
  }

  return { isVerification: false, ok: false };
}
