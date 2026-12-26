/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { brainDir } from "@app/storage";
import { basename, join, resolve } from "node:path";
import { registerGuardedTool } from "../../common/toolSafety";

let customWorkflowStorageDirResolver: ((baseCwd: string) => string) | null = null;

export function setWorkflowStorageDirResolver(resolver: ((baseCwd: string) => string) | null): void {
  customWorkflowStorageDirResolver = resolver;
}

function resolveThreadId(ctx: unknown): string | undefined {
  const rec = ctx as { sessionManager?: { getSessionId?: () => string }; sessionId?: string } | undefined;
  const id = rec?.sessionManager?.getSessionId?.() ?? rec?.sessionId;
  return typeof id === "string" && id.trim() ? id.trim() : undefined;
}

function workflowDir(baseCwd: string, threadId?: string): string {
  if (customWorkflowStorageDirResolver) {
    return customWorkflowStorageDirResolver(baseCwd);
  }
  if (threadId) {
    return brainDir(threadId);
  }
  const workspaceKey = createHash("sha1").update(resolve(baseCwd || ".")).digest("hex").slice(0, 12);
  return join(brainDir(), workspaceKey);
}

function safeName(raw: string, fallback: string): string {
  const clean = raw.replace(/[^a-zA-Z0-9._-]/g, "").replace(/^\.+/, "").slice(0, 64);
  return clean && clean !== "." && clean !== ".." ? clean : fallback;
}

export function registerPlanAndArtifactTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "planSet",
    label: "Create or update plan",
    description: "Write or update a persistent Markdown implementation plan for the active workspace.",
    access: "write",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Plan title" },
        markdown: { type: "string", description: "Full Markdown plan content" },
        approved: { type: "boolean", description: "Whether plan is approved (default false)" },
      },
      required: ["markdown"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const dir = workflowDir((ctx as { cwd?: string } | undefined)?.cwd || baseCwd, resolveThreadId(ctx));
      await mkdir(dir, { recursive: true });
      const planFile = join(dir, "implementation_plan.md");
      const metaFile = join(dir, "planMeta.json");
      const markdown = String(params.markdown);
      await writeFile(planFile, markdown, "utf8");
      const heading = /^\s*#\s+(.+)$/m.exec(markdown)?.[1]?.trim();
      const title =
        typeof params.title === "string" && params.title.trim()
          ? params.title.trim()
          : heading || "Implementation Plan";
      const approved = Boolean(params.approved);
      const meta = {
        title,
        approved,
        updatedAt: new Date().toISOString(),
        chars: markdown.length,
      };
      await writeFile(metaFile, `${JSON.stringify(meta, null, 2)}\n`, "utf8");
      const tid = resolveThreadId(ctx);
      if (tid && !approved) {
        try {
          const { getBrainController } = await import("../../../brain");
          const brain = getBrainController();
          if (brain) {
            const activeCwd = (ctx as { cwd?: string } | undefined)?.cwd || baseCwd;
            await brain.planWorkflow.submitPlan({
              threadId: tid,
              baseCwd: activeCwd,
              title,
              planFile,
              markdown,
            });
          }
        } catch {
          // Non-fatal if Brain workflow controller is unavailable in isolated unit tests
        }
      }
      return {
        content: [{ type: "text", text: `Saved plan to ${planFile} (${markdown.length} chars, approved=${meta.approved})` }],
        details: { ok: true, planFile, markdown, ...meta },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "planGet",
    label: "Read current plan",
    description: "Read the stored workspace implementation plan and approval status.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {},
    },
    execute: async (_id, _params, _signal, _onUpdate, ctx) => {
      const dir = workflowDir((ctx as { cwd?: string } | undefined)?.cwd || baseCwd, resolveThreadId(ctx));
      const canonicalPlanFile = join(dir, "implementation_plan.md");
      const legacyPlanFile = join(dir, "plan.md");
      const planFile = existsSync(canonicalPlanFile) ? canonicalPlanFile : legacyPlanFile;
      const metaFile = join(dir, "planMeta.json");
      if (!existsSync(planFile)) {
        return { content: [{ type: "text", text: "No active plan stored in session." }], details: { ok: true, exists: false } };
      }
      const [markdown, metaRaw] = await Promise.all([
        readFile(planFile, "utf8"),
        existsSync(metaFile) ? readFile(metaFile, "utf8") : Promise.resolve("{}"),
      ]);
      const meta = JSON.parse(metaRaw) as Record<string, unknown>;
      return {
        content: [{ type: "text", text: `${JSON.stringify(meta)}\n\n${markdown}` }],
        details: { ok: true, exists: true, ...meta },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "artWrite",
    label: "Write workflow artifact",
    description: "Create or overwrite a persistent Markdown/JSON/text artifact in session artifact storage.",
    access: "write",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Artifact filename e.g. 'report.md'" },
        content: { type: "string", description: "Artifact text content" },
      },
      required: ["name", "content"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const dir = workflowDir((ctx as { cwd?: string } | undefined)?.cwd || baseCwd, resolveThreadId(ctx));
      await mkdir(dir, { recursive: true });
      const fileName = safeName(basename(String(params.name)), "artifact.md");
      const outPath = join(dir, fileName);
      const body = String(params.content ?? "");
      await writeFile(outPath, body, "utf8");
      return {
        content: [{ type: "text", text: `Saved artifact ${fileName} (${body.length} chars) at ${outPath}` }],
        details: { ok: true, name: fileName, path: outPath, bytes: Buffer.byteLength(body, "utf8") },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "artRead",
    label: "List or read artifacts",
    description: "List all saved session artifacts or read a specific artifact's contents.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Optional artifact filename to read; omit to list all" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const dir = workflowDir((ctx as { cwd?: string } | undefined)?.cwd || baseCwd, resolveThreadId(ctx));
      const legacyDir = join(dir, "artifacts");
      if (!existsSync(dir) && !existsSync(legacyDir)) {
        return { content: [{ type: "text", text: "No artifacts saved yet." }], details: { ok: true, count: 0 } };
      }
      if (typeof params.name === "string" && params.name.trim()) {
        const fileName = safeName(basename(params.name.trim()), "");
        if (!fileName) {
          throw new Error("Invalid artifact filename.");
        }
        const directTarget = join(dir, fileName);
        const legacyTarget = join(legacyDir, fileName);
        const target = existsSync(directTarget) ? directTarget : legacyTarget;
        const text = await readFile(target, "utf8");
        return { content: [{ type: "text", text }], details: { ok: true, name: fileName, path: target } };
      }
      const rootNames = existsSync(dir) ? (await readdir(dir)).filter((n) => n !== "artifacts" && n !== "planMeta.json") : [];
      const legacyNames = existsSync(legacyDir) ? await readdir(legacyDir) : [];
      const seen = new Set<string>();
      const items: Array<{ name: string; bytes: number; modifiedAt: string }> = [];
      for (const [base, list] of [[dir, rootNames], [legacyDir, legacyNames]] as const) {
        for (const n of list) {
          if (seen.has(n)) continue;
          const st = await stat(join(base, n));
          if (!st.isFile()) continue;
          seen.add(n);
          items.push({ name: n, bytes: st.size, modifiedAt: st.mtime.toISOString() });
        }
      }
      return {
        content: [{ type: "text", text: JSON.stringify(items, null, 2) }],
        details: { ok: true, count: items.length, artifacts: items },
      };
    },
  });
}
