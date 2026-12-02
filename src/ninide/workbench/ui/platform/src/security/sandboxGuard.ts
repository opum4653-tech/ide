/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type SandboxAction = "allow" | "deny" | "ask";

export interface FileRule {
   
  pattern: string;
   
  action: SandboxAction;
}

export interface ProcessRule {
  pattern: string;
  action: SandboxAction;
}

export interface SandboxRules {
   
  defaultAction: SandboxAction;
   
  fileRules: FileRule[];
   
  processRules: ProcessRule[];
}

export const DEFAULT_SANDBOX_RULES: SandboxRules = {
  defaultAction: "ask",
  fileRules: [
    { pattern: "**/.ssh/**", action: "deny" },
    { pattern: "**/.gnupg/**", action: "deny" },
    { pattern: "**/.aws/credentials", action: "deny" },
    { pattern: "**/.git/config", action: "deny" },
    { pattern: "**/Temp/**", action: "allow" },
    { pattern: "**/.env", action: "deny" },
  ],
  processRules: [
    { pattern: "**/cmd.exe", action: "allow" },
    { pattern: "**/powershell.exe", action: "allow" },
    { pattern: "**/bash", action: "allow" },
    { pattern: "**/sh", action: "allow" },
  ],
};

export function globToRegex(pattern: string): RegExp {
   
  let re = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&");
   
  re = re.replace(/\*\*/g, "::DS::");
   
  re = re.replace(/\*/g, "[^/\\\\]*");
  re = re.replace(/::DS::/g, ".*");
   
  re = re.replace(/%[^%/\\]+%/g, "[^/\\\\]+");
  return new RegExp(`^${re}$`, "i");
}

export function matchGlob(path: string, pattern: string): boolean {
  return globToRegex(pattern).test(path.replace(/\\/g, "/"));
}

export function checkFileAccess(path: string, rules: SandboxRules = DEFAULT_SANDBOX_RULES): SandboxAction {
  const normalized = path.replace(/\\/g, "/");
  for (const rule of rules.fileRules) {
    if (matchGlob(normalized, rule.pattern)) return rule.action;
  }
  return rules.defaultAction;
}

export function checkProcessAccess(exePath: string, rules: SandboxRules = DEFAULT_SANDBOX_RULES): SandboxAction {
  const normalized = exePath.replace(/\\/g, "/");
  for (const rule of rules.processRules) {
    if (matchGlob(normalized, rule.pattern)) return rule.action;
  }
  return rules.defaultAction;
}

export interface PrecheckResult {
   
  action: SandboxAction;
   
  matchedRule?: string;
   
  target: string;
   
  reason: string;
}

export function precheckCommand(command: string, rules: SandboxRules = DEFAULT_SANDBOX_RULES): PrecheckResult {
  const tokens = command.split(/\s+/).filter(Boolean);
  const rank: Record<SandboxAction, number> = { allow: 0, ask: 1, deny: 2 };
  let denyHit: PrecheckResult | null = null;
  let bestExplicit: PrecheckResult | null = null;
  for (const tok of tokens) {
    const looksLikePath = /[\\/]/.test(tok) || /^[A-Za-z]:[\\/]/.test(tok) || /^\.[\w-]+/.test(tok);
    if (!looksLikePath) continue;
    const normalized = tok.replace(/\\/g, "/");
    const matched = rules.fileRules.find((r) => matchGlob(normalized, r.pattern));
    const action = matched ? matched.action : rules.defaultAction;
    const entry: PrecheckResult = {
      action,
      matchedRule: matched?.pattern,
      target: tok,
      reason:
        action === "deny"
          ? `路径受保护(${matched?.pattern ?? "deny"})`
          : action === "ask"
            ? "路径需确认"
            : "路径允许",
    };
    if (action === "deny") {
      denyHit = entry;
      break;  
    }
     
    if (matched && (!bestExplicit || rank[action] >= rank[bestExplicit.action])) {
      bestExplicit = entry;
    }
  }
  if (denyHit) return denyHit;
  if (bestExplicit) return bestExplicit;
  return { action: rules.defaultAction, target: command, reason: "默认策略" };
}

export function serializeRules(rules: SandboxRules): string {
  return JSON.stringify(rules);
}
export function deserializeRules(json: string, fallback = DEFAULT_SANDBOX_RULES): SandboxRules {
  try {
    const obj = JSON.parse(json) as SandboxRules;
    if (!obj.defaultAction || !Array.isArray(obj.fileRules)) return fallback;
    return obj;
  } catch {
    return fallback;
  }
}

export interface ExecResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
   
  sandboxed: boolean;
}

export interface SandboxExecutor {
   
  readonly id: string;
   
  readonly isSandboxed: boolean;
   
  exec(command: string, opts?: { cwd?: string }): Promise<ExecResult>;
}

export class PassthroughExecutor implements SandboxExecutor {
  readonly id = "passthrough";
  readonly isSandboxed = false;
  constructor(
    private readonly run: (cmd: string, opts?: { cwd?: string }) => Promise<ExecResult>,
  ) {}
  async exec(command: string, opts?: { cwd?: string }): Promise<ExecResult> {
    return this.run(command, opts);
  }
}

export interface SandboxRuntimeLike {
   
  exec(command: string, opts?: { cwd?: string }): Promise<{ stdout: string; stderr: string; exitCode: number | null }>;
}

export class AnthropicSandboxExecutor implements SandboxExecutor {
  readonly id = "anthropic-sandbox-runtime";
  readonly isSandboxed = true;
  constructor(private readonly sandbox: SandboxRuntimeLike) {}
  async exec(command: string, opts?: { cwd?: string }): Promise<ExecResult> {
    const res = await this.sandbox.exec(command, opts);
    return { ...res, sandboxed: true };
  }
}

let activeExecutor: SandboxExecutor | null = null;

export function setSandboxExecutor(executor: SandboxExecutor): void {
  activeExecutor = executor;
}

export function getSandboxExecutor(): SandboxExecutor | null {
  return activeExecutor;
}

export function resetSandboxExecutor(): void {
  activeExecutor = null;
}

/**
 * 安全执行命令:先做 precheck(纯逻辑守卫),deny 直接拒绝;allow/ask 时委托给
 * 当前沙箱执行器(若有 OS 级执行器则隔离执行,否则用传入的 fallback 直通执行)。
 *
 * @param command 命令文本
 * @param rules 沙箱规则集
 * @param fallbackExec 无 OS 级沙箱时的直通执行函数(运行时 = Electron-compatible shell 命令)
 * @param opts 执行选项(cwd)
 */
export async function safeExec(
  command: string,
  rules: SandboxRules = DEFAULT_SANDBOX_RULES,
  fallbackExec: (cmd: string, opts?: { cwd?: string }) => Promise<ExecResult>,
  opts?: { cwd?: string },
): Promise<ExecResult> {
   
  const precheck = precheckCommand(command, rules);
  if (precheck.action === "deny") {
    return {
      stdout: "",
      stderr: `命令被沙箱守卫拒绝:${precheck.reason}(路径 ${precheck.target})`,
      exitCode: null,
      sandboxed: false,
    };
  }
   
  const executor = activeExecutor ?? new PassthroughExecutor(fallbackExec);
  return executor.exec(command, opts);
}
