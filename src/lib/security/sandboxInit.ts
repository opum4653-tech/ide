/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  AnthropicSandboxExecutor,
  setSandboxExecutor,
  getSandboxExecutor,
  DEFAULT_SANDBOX_RULES,
  type SandboxRuntimeLike,
} from "./sandboxGuard";

const SANDBOX_PACKAGE = "@anthropic-ai/sandbox-runtime";

export type SandboxActivationStatus =
  | { activated: true; version: string | undefined }
  | { activated: false; reason: "not-installed" | "import-failed" | "already-active" };

/**
 * 尝试自动激活 @anthropic-ai/sandbox-runtime。
 *  - 已激活 → 返回 already-active。
 *  - 包未安装(import 失败)→ 返回 not-installed,降级为 passthrough。
 *  - 包已安装 → 创建沙箱实例,setSandboxExecutor,返回 activated。
 *
 * @param policy 沙箱策略(默认用 DEFAULT_SANDBOX_RULES 转换)
 */
export async function tryActivateSandbox(
  policy?: Record<string, unknown>,
  deps?: { moduleResolver?: () => Promise<Record<string, unknown>> },
): Promise<SandboxActivationStatus> {
   
  const existing = getSandboxExecutor();
  if (existing?.isSandboxed) {
    return { activated: false, reason: "already-active" };
  }

  let mod: Record<string, unknown>;
  try {
     
    mod = deps?.moduleResolver
      ? await deps.moduleResolver()
      : ((await import(/* @vite-ignore */ SANDBOX_PACKAGE)) as Record<string, unknown>);
  } catch {
    return { activated: false, reason: "not-installed" };
  }

  try {
    const sandbox = createSandboxFromModule(mod, policy);
    if (!sandbox) return { activated: false, reason: "import-failed" };
    setSandboxExecutor(new AnthropicSandboxExecutor(sandbox));
    const version = typeof mod.version === "string" ? mod.version : undefined;
    return { activated: true, version };
  } catch {
    return { activated: false, reason: "import-failed" };
  }
}

function createSandboxFromModule(
  mod: Record<string, unknown>,
  policy?: Record<string, unknown>,
): SandboxRuntimeLike | null {
  const defaultPolicy = policy ?? sandboxRulesToPolicy(DEFAULT_SANDBOX_RULES);

  const defaultExport = mod.default ?? mod;
  if (typeof defaultExport === "function") {
    const result = (defaultExport as (p: unknown) => unknown)(defaultPolicy);
    if (isSandboxInstance(result)) return toSandboxRuntime(result);
     
    try {
      const inst = new (defaultExport as { new (p: unknown): unknown })(defaultPolicy);
      if (isSandboxInstance(inst)) return toSandboxRuntime(inst);
    } catch {
       
    }
  }

  const createFn = mod.createSandbox ?? mod.createSandboxFromPolicy;
  if (typeof createFn === "function") {
    const inst = (createFn as (p: unknown) => unknown)(defaultPolicy);
    if (isSandboxInstance(inst)) return toSandboxRuntime(inst);
  }

  const SandboxClass = mod.Sandbox;
  if (typeof SandboxClass === "function") {
    try {
      const inst = new (SandboxClass as { new (p: unknown): unknown })(defaultPolicy);
      if (isSandboxInstance(inst)) return toSandboxRuntime(inst);
    } catch {
       
    }
  }

  return null;
}

function isSandboxInstance(obj: unknown): boolean {
  if (typeof obj !== "object" || obj === null) return false;
  const o = obj as Record<string, unknown>;
  return typeof o.exec === "function" || typeof o.run === "function";
}

function toSandboxRuntime(obj: unknown): SandboxRuntimeLike {
  const o = obj as Record<string, (...a: unknown[]) => unknown>;
   
  if (typeof o.exec === "function") {
    return { exec: o.exec as SandboxRuntimeLike["exec"] };
  }
   
  return {
    exec: async (command: string, opts?: { cwd?: string }) => {
      const res = (await o.run(command, opts)) as { stdout?: string; stderr?: string; exitCode?: number | null };
      return {
        stdout: res.stdout ?? "",
        stderr: res.stderr ?? "",
        exitCode: res.exitCode ?? null,
      };
    },
  };
}

export function sandboxRulesToPolicy(
  rules: typeof DEFAULT_SANDBOX_RULES,
): Record<string, unknown> {
  return {
    defaultAction: rules.defaultAction,
    fileRules: rules.fileRules.map((r) => ({ pattern: r.pattern, action: r.action })),
    networkPolicy: { enabled: true, default: "allow" },
  };
}

export function isSandboxActive(): boolean {
  return !!getSandboxExecutor()?.isSandboxed;
}
