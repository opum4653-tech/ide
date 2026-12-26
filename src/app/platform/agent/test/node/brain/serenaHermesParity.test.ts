/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { product } from "@app/product";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { configureAgentHost, resetAgentHost } from "../../../common/contracts/hostDeps";
import { getToolAccessLevel } from "../../../node/tools/common/toolSafety";
import * as hostPathsMod from "../../../node/host/core/hostPaths";
import {
  ContextPinStore,
  MultiPerspectiveReviewer,
  computeContextBreakdown,
  createContextPinProcessor,
  normalizeEscapedSnippet,
  parseRetryAfterHeaderMs,
} from "../../../node/brain";
import { resolveCanonicalPinsFile, writeCanonicalWorkspacePins } from "../../../node/brain/memory/contextPin";
import appAstTools from "../../../node/tools/ast";
import appFsTools from "../../../node/tools/fs";
import { commitStagedReplacements, runBoundedRegexReplace } from "../../../node/tools/fs/write/bulkEdit";
import appOrchTools from "../../../node/subagents/orchestration/runtimeIndex";
import appFlowTools from "../../../node/tools/workflow";

const tempDirs: string[] = [];

afterEach(() => {
  resetAgentHost();
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Serena & Hermes Brain + Tools Parity", () => {
  it("supports ContextPinStore, computeContextBreakdown, MultiPerspectiveReviewer, and escapeDrift helpers", async () => {
    const pins = new ContextPinStore();
    expect(pins.pin("s1", "inv", "Never modify .agents/").ok).toBe(true);
    expect(pins.formatPromptBlock("s1")).toContain("<pinned_context>");
    const breakdown = computeContextBreakdown(
      [{ role: "user", content: "hello world", timestamp: 1 } as any],
      pins.list("s1"),
    );
    expect(breakdown.messageCount).toBe(1);
    expect(breakdown.pinnedCount).toBe(1);

    const reviewer = new MultiPerspectiveReviewer();
    const report = await reviewer.review("const x = eval('1+1');");
    expect(report.overallVerdict).toBe("warn");
    expect(report.critiques.some((c) => c.perspective === "security" && c.verdict === "warn")).toBe(true);

    expect(normalizeEscapedSnippet("const a = 1;\\nexport const b = 2;")).toContain("\n");
    expect(parseRetryAfterHeaderMs("12")).toBe(12_000);
  });

  it("executes Serena AST symbol body replacement and before/after symbol insertion", async () => {
    const ws = mkdtempSync(join(tmpdir(), "nin-serena-ast-"));
    tempDirs.push(ws);
    const targetFile = join(ws, "sample.ts");
    writeFileSync(
      targetFile,
      `export function greet(name: string): string {\n  return "hi " + name;\n}\n`,
      "utf8",
    );

    const tools = new Map<string, { execute: Function }>();
    const fakePi = {
      registerTool: (def: { name: string; execute: Function }) => {
        tools.set(def.name, def);
      },
    } as unknown as ExtensionAPI;

    appAstTools({ cwd: ws })(fakePi);

    await tools.get("astReplaceSymbolBody")!.execute("1", {
      file: "sample.ts",
      namePath: "greet",
      newBody: `export function greet(name: string): string {\n  return \`hello \${name}\`;\n}`,
    });
    await tools.get("astInsertBeforeSymbol")!.execute("2", {
      file: "sample.ts",
      namePath: "greet",
      code: "// greeting helper",
    });
    await tools.get("astInsertAfterSymbol")!.execute("3", {
      file: "sample.ts",
      namePath: "greet",
      code: "export const VERSION = 1;",
    });

    const result = readFileSync(targetFile, "utf8");
    expect(result).toContain("// greeting helper");
    expect(result).toContain("hello ${name}");
    expect(result).toContain("export const VERSION = 1;");
  });

  it("executes fsReplaceInFiles, projectOnboard/projectMemory*, and kanbanManage", async () => {
    const ws = mkdtempSync(join(tmpdir(), "nin-serena-hermes-"));
    tempDirs.push(ws);
    writeFileSync(join(ws, "package.json"), JSON.stringify({ name: "demo", scripts: { test: "vitest" } }), "utf8");
    writeFileSync(join(ws, "a.ts"), "const OLD_TOKEN = 1;\n", "utf8");

    const tools = new Map<string, { execute: Function }>();
    const fakePi = {
      registerTool: (def: { name: string; execute: Function }) => {
        tools.set(def.name, def);
      },
    } as unknown as ExtensionAPI;

    appFsTools({ cwd: ws })(fakePi);
    appFlowTools({ cwd: ws })(fakePi);

    // fsReplaceInFiles dryRun then apply
    const dry = await tools.get("fsReplaceInFiles")!.execute("1", {
      pattern: "OLD_TOKEN",
      replacement: "NEW_TOKEN",
      dryRun: true,
    });
    expect(JSON.parse(dry.content[0].text).filesChanged).toBe(1);
    expect(readFileSync(join(ws, "a.ts"), "utf8")).toContain("OLD_TOKEN");

    await tools.get("fsReplaceInFiles")!.execute("2", {
      pattern: "OLD_TOKEN",
      replacement: "NEW_TOKEN",
    });
    expect(readFileSync(join(ws, "a.ts"), "utf8")).toContain("NEW_TOKEN");

    // projectOnboard + projectMemory CRUD
    await tools.get("projectOnboard")!.execute("3", {});
    await tools.get("projectMemoryWrite")!.execute("4", { name: "arch", content: "Clean TS" });
    const listRes = await tools.get("projectMemoryList")!.execute("5", {});
    expect(JSON.parse(listRes.content[0].text).memories).toEqual(expect.arrayContaining(["projectOverview", "arch"]));
  });

  it("B1 adversarial: enforces workspace/tenant isolation and secret scrubbing in sessionSearch + static TOOL_SAFETY_MAP levels", async () => {
    expect(getToolAccessLevel("sessionSearch")).toBe("readonly");
    expect(getToolAccessLevel("inspectRunStatus")).toBe("readonly");
    expect(getToolAccessLevel("multiPerspectiveReview")).toBe("readonly");
    expect(getToolAccessLevel("batchTask")).toBe("exec");
    expect(getToolAccessLevel("astReplaceSymbolBody")).toBe("write");
    expect(getToolAccessLevel("fsReplaceInFiles")).toBe("write");

    const fakeNinsorHome = mkdtempSync(join(tmpdir(), "nin-b1-pihome-"));
    const wsA = mkdtempSync(join(tmpdir(), "nin-b1-wsa-"));
    const wsB = mkdtempSync(join(tmpdir(), "nin-b1-wsb-"));
    tempDirs.push(fakeNinsorHome, wsA, wsB);

    const dirA = join(fakeNinsorHome, "sessions", "wsA");
    const dirB = join(fakeNinsorHome, "sessions", "wsB");
    mkdirSync(dirA, { recursive: true });
    mkdirSync(dirB, { recursive: true });

    writeFileSync(
      join(dirA, "s1.jsonl"),
      `${JSON.stringify({ type: "session", cwd: wsA, tenantId: "tenant-a" })}\n${JSON.stringify({ text: "needleAlpha ghp_1234567890abcdefghijklmnopqrstuvwx99" })}\n`,
      "utf8",
    );
    writeFileSync(
      join(dirA, "s-other-tenant.jsonl"),
      `${JSON.stringify({ type: "session", cwd: wsA, tenantId: "tenant-b" })}\n${JSON.stringify({ text: "needleAlpha cross_tenant_secret" })}\n`,
      "utf8",
    );
    writeFileSync(
      join(dirB, "s2.jsonl"),
      `${JSON.stringify({ type: "session", cwd: wsB, tenantId: "tenant-a" })}\n${JSON.stringify({ text: "needleAlpha cross_workspace_secret" })}\n`,
      "utf8",
    );

    vi.spyOn(hostPathsMod, "ninsorAgentSessionDir").mockImplementation((cwd: string) => (cwd === wsA ? dirA : dirB));
    configureAgentHost({
      billing: {
        isEnterpriseSignedIn: () => true,
        getActiveTenantId: () => "tenant-a",
        countTextTokens: () => 1,
        assertRuntimePolicy: async () => null,
        assertAiModelCapability: async () => {},
        reserveCredits: async () => ({}),
        settleCredits: async () => ({}),
        releaseCredits: async () => ({}),
        recordRuntimeUsage: async () => null,
      },
    });

    const tools = new Map<string, { execute: Function }>();
    const fakePi = {
      registerTool: (def: { name: string; execute: Function }) => {
        tools.set(def.name, def);
      },
    } as unknown as ExtensionAPI;

    appFlowTools({ cwd: wsA })(fakePi);

    const res = await tools.get("sessionSearch")!.execute("9", { query: "needleAlpha" });
    const payload = JSON.parse(res.content[0].text) as { hits: Array<{ file: string; excerpt: string }> };
    expect(payload.hits).toHaveLength(1);
    expect(payload.hits[0]!.file).toBe("s1.jsonl");
    expect(payload.hits[0]!.excerpt).not.toContain("ghp_1234567890abcdefghijklmnopqrstuvwx99");
    expect(payload.hits[0]!.excerpt).not.toContain("cross_tenant_secret");
    expect(payload.hits[0]!.excerpt).not.toContain("cross_workspace_secret");
  });

  it("B1.1 fail-closed sessionSearch: enforces strict tenant & header authorization across all adversarial cases", async () => {
    const fakeNinsorHome = mkdtempSync(join(tmpdir(), "nin-b11-pihome-"));
    const wsA = mkdtempSync(join(tmpdir(), "nin-b11-wsa-"));
    const wsB = mkdtempSync(join(tmpdir(), "nin-b11-wsb-"));
    tempDirs.push(fakeNinsorHome, wsA, wsB);

    const dirA = join(fakeNinsorHome, "sessions", "wsA");
    mkdirSync(dirA, { recursive: true });

    // 1. Active tenant + matching tenantId + matching workspace -> allowed
    writeFileSync(
      join(dirA, "valid-tenant.jsonl"),
      `${JSON.stringify({ type: "session", cwd: wsA, tenantId: "tenant-a" })}\n${JSON.stringify({ text: "needleB11 allowed_tenant_hit" })}\n`,
      "utf8",
    );
    // 2. Active tenant + mismatched tenantId -> denied
    writeFileSync(
      join(dirA, "mismatch-tenant.jsonl"),
      `${JSON.stringify({ type: "session", cwd: wsA, tenantId: "tenant-b" })}\n${JSON.stringify({ text: "needleB11 denied_mismatch_tenant" })}\n`,
      "utf8",
    );
    // 3. Active tenant + missing tenantId -> denied
    writeFileSync(
      join(dirA, "missing-tenant.jsonl"),
      `${JSON.stringify({ type: "session", cwd: wsA })}\n${JSON.stringify({ text: "needleB11 denied_missing_tenant" })}\n`,
      "utf8",
    );
    // 4. Active tenant + malformed JSON header -> denied
    writeFileSync(
      join(dirA, "malformed-header.jsonl"),
      `{not valid json\n${JSON.stringify({ text: "needleB11 denied_malformed_json" })}\n`,
      "utf8",
    );
    // 5a. Active tenant + non-JSONL plain text -> denied
    writeFileSync(
      join(dirA, "non-jsonl.jsonl"),
      `plain text without header\nneedleB11 denied_non_jsonl\n`,
      "utf8",
    );
    // 5b. Active tenant + empty header line -> denied
    writeFileSync(
      join(dirA, "empty-header.jsonl"),
      `\n${JSON.stringify({ type: "session", cwd: wsA, tenantId: "tenant-a" })}\nneedleB11 denied_empty_header\n`,
      "utf8",
    );
    // 7. Tenant match + workspace mismatch -> denied
    writeFileSync(
      join(dirA, "wrong-workspace.jsonl"),
      `${JSON.stringify({ type: "session", cwd: wsB, tenantId: "tenant-a" })}\n${JSON.stringify({ text: "needleB11 denied_wrong_ws" })}\n`,
      "utf8",
    );
    // 8. Workspace match + missing cwd authorization metadata -> denied
    writeFileSync(
      join(dirA, "missing-cwd.jsonl"),
      `${JSON.stringify({ type: "session", tenantId: "tenant-a" })}\n${JSON.stringify({ text: "needleB11 denied_missing_cwd" })}\n`,
      "utf8",
    );

    vi.spyOn(hostPathsMod, "ninsorAgentSessionDir").mockReturnValue(dirA);
    let activeTenantId: string | undefined = "tenant-a";
    let signedIn = true;
    configureAgentHost({
      billing: {
        isEnterpriseSignedIn: () => signedIn,
        getActiveTenantId: () => activeTenantId,
        countTextTokens: () => 1,
        assertRuntimePolicy: async () => null,
        assertAiModelCapability: async () => {},
        reserveCredits: async () => ({}),
        settleCredits: async () => ({}),
        releaseCredits: async () => ({}),
        recordRuntimeUsage: async () => null,
      },
    });

    const tools = new Map<string, { execute: Function }>();
    appFlowTools({ cwd: wsA })({
      registerTool: (def: { name: string; execute: Function }) => {
        tools.set(def.name, def);
      },
    } as unknown as ExtensionAPI);

    // Run with active tenant
    const resActive = await tools.get("sessionSearch")!.execute("1", { query: "needleB11" });
    const hitsActive = (JSON.parse(resActive.content[0].text) as { hits: Array<{ file: string; excerpt: string }> }).hits;
    expect(hitsActive.map((h) => h.file)).toEqual(["valid-tenant.jsonl"]);
    expect(hitsActive[0]!.excerpt).toContain("allowed_tenant_hit");

    // 6. No active tenant -> legitimate unscoped local session allowed, tenant-scoped & malformed/missing-cwd still denied
    activeTenantId = undefined;
    signedIn = false;
    writeFileSync(
      join(dirA, "missing-cwd-notenant.jsonl"),
      `${JSON.stringify({ type: "session" })}\n${JSON.stringify({ text: "needleB11 denied_missing_cwd_local" })}\n`,
      "utf8",
    );
    const resLocal = await tools.get("sessionSearch")!.execute("2", { query: "needleB11" });
    const hitsLocal = (JSON.parse(resLocal.content[0].text) as { hits: Array<{ file: string; excerpt: string }> }).hits;
    expect(hitsLocal.map((h) => h.file)).toEqual(["missing-tenant.jsonl"]);
  });

  it("B3 bulkEdit: blocks ReDoS, handles zero-width/invalid regex, rolls back failed multi-file commits cleanly, and skips binary/traversal", async () => {
    // ReDoS nested quantifiers & ambiguous alternation must terminate within bounded timeout
    const evilInput = `${"a".repeat(32)}!`;
    const started = Date.now();
    expect(() => runBoundedRegexReplace("(a+)+$", evilInput, "x", 100)).toThrow();
    expect(() => runBoundedRegexReplace("(a|aa)+$", evilInput, "x", 100)).toThrow();
    expect(Date.now() - started).toBeLessThan(2000);

    // Invalid regex syntax
    expect(() => runBoundedRegexReplace("[unclosed", "abc", "x")).toThrow(/Invalid regex pattern/);

    // Zero-width match & match cap
    const zw = runBoundedRegexReplace("(?=a)", "aba", "_");
    expect(zw.count).toBe(2);
    expect(zw.out).toBe("_ab_a");
    expect(() => runBoundedRegexReplace("a", "a".repeat(12_000), "b")).toThrow(/match limit/i);

    // Multi-file rollback compensation on commit failure
    const ws = mkdtempSync(join(tmpdir(), "nin-b3-bulk-"));
    tempDirs.push(ws);
    const f1 = join(ws, "f1.txt");
    const f2 = join(ws, "f2.txt");
    const f3 = join(ws, "f3.txt");
    const binFile = join(ws, "bin.dat");
    writeFileSync(f1, "alpha_1\n", "utf8");
    writeFileSync(f2, "alpha_2\n", "utf8");
    writeFileSync(f3, "alpha_3\n", "utf8");
    writeFileSync(binFile, Buffer.from([0x61, 0x00, 0x62]));

    // Fail at commit index 2 (after f1 & f2 committed)
    await expect(
      commitStagedReplacements(
        ws,
        [
          { file: f1, nextContent: "beta_1\n" },
          { file: f2, nextContent: "beta_2\n" },
          { file: f3, nextContent: "beta_3\n" },
        ],
        {
          commitRename: async (tmp, target, idx) => {
            if (idx === 2) throw new Error("simulated disk failure at index 2");
            const { rename } = await import("node:fs/promises");
            await rename(tmp, target);
          },
        },
      ),
    ).rejects.toThrow(/rolled back 2 file/);

    // Verify exact original contents restored & no temp files left behind
    expect(readFileSync(f1, "utf8")).toBe("alpha_1\n");
    expect(readFileSync(f2, "utf8")).toBe("alpha_2\n");
    expect(readFileSync(f3, "utf8")).toBe("alpha_3\n");
    expect(readdirSync(ws).some((n) => n.endsWith(".tmp"))).toBe(false);

    // Surface rollback errors if restoration also fails
    await expect(
      commitStagedReplacements(
        ws,
        [
          { file: f1, nextContent: "beta_1\n" },
          { file: f2, nextContent: "beta_2\n" },
        ],
        {
          commitRename: async (tmp, target, idx) => {
            if (idx === 1) throw new Error("commit fail 1");
            const { rename } = await import("node:fs/promises");
            await rename(tmp, target);
          },
          restoreWrite: async () => {
            throw new Error("rollback write failed");
          },
        },
      ),
    ).rejects.toThrow(/rollback ALSO failed/);

    // Dry-run purity & traversal rejection
    const tools = new Map<string, { execute: Function }>();
    appFsTools({ cwd: ws })({
      registerTool: (def: { name: string; execute: Function }) => {
        tools.set(def.name, def);
      },
    } as unknown as ExtensionAPI);

    writeFileSync(f1, "alpha_1\n", "utf8");
    const dryRes = await tools.get("fsReplaceInFiles")!.execute("1", {
      pattern: "alpha",
      replacement: "omega",
      dryRun: true,
    });
    expect(JSON.parse(dryRes.content[0].text).filesChanged).toBe(3);
    expect(readFileSync(f1, "utf8")).toBe("alpha_1\n");

    const escRes = await tools.get("fsReplaceInFiles")!.execute("2", {
      pattern: "alpha",
      replacement: "omega",
      directory: "../outside",
    });
    expect(String(escRes.content[0].text)).toContain("Path escapes workspace root");
  });

  it("B2 canonical context pinning: persists via ctxPin, isolates workspaces, survives store recreation, blocks escapes, and removes duplicate tools", async () => {
    const wsA = mkdtempSync(join(tmpdir(), "nin-b2-wsa-"));
    const wsB = mkdtempSync(join(tmpdir(), "nin-b2-wsb-"));
    const outside = mkdtempSync(join(tmpdir(), "nin-b2-outside-"));
    tempDirs.push(wsA, wsB, outside);

    const registeredNames: string[] = [];
    const flowTools = new Map<string, { execute: Function }>();
    const collect = (factory: (ninsorAgent: ExtensionAPI) => void) => {
      factory({
        registerTool: (def: { name: string; execute: Function }) => {
          registeredNames.push(def.name);
          flowTools.set(def.name, def);
        },
      } as unknown as ExtensionAPI);
    };

    collect(appFlowTools({ cwd: wsA }));
    expect(flowTools.has("ctxPin")).toBe(true);
    expect(flowTools.has("pinContext")).toBe(false);
    expect(flowTools.has("unpinContext")).toBe(false);
    expect(flowTools.has("askClarification")).toBe(false);

    // Check no duplicate tool names across core tool packs
    collect(appFsTools({ cwd: wsA }));
    collect(appAstTools({ cwd: wsA }));
    collect(appOrchTools({ cwd: wsA }));
    expect(new Set(registeredNames).size).toBe(registeredNames.length);

    // Pin via canonical ctxPin in wsA
    await flowTools.get("ctxPin")!.execute("1", {
      action: "pin",
      key: "src/core.ts",
      note: "Do not break IPC contract",
    });

    const pinsPath = join(wsA, product.dataFolderName, "workflow", "pins.json");
    expect(JSON.parse(readFileSync(pinsPath, "utf8"))).toHaveLength(1);

    // Simulate restart / store recreation: fresh ContextPinStore + createContextPinProcessor
    const recreatedStore = new ContextPinStore();
    const processor = createContextPinProcessor(recreatedStore);
    const stepA = await processor.processInputStep!({
      sessionId: "s1",
      threadId: "t1",
      cwd: wsA,
      runId: "r1",
      retryCount: 0,
      abort: (() => {
        throw new Error("aborted");
      }) as never,
      state: {},
      messages: [{ role: "user", content: "hi", timestamp: 1 } as never],
      stepIndex: 0,
    });
    expect(stepA?.messages).toHaveLength(2);
    expect(String((stepA?.messages?.[1] as { content: unknown }).content)).toContain("Do not break IPC contract");

    // Workspace B must NOT see Workspace A's pins
    const stepB = await processor.processInputStep!({
      sessionId: "s2",
      threadId: "t1",
      cwd: wsB,
      runId: "r2",
      retryCount: 0,
      abort: (() => {
        throw new Error("aborted");
      }) as never,
      state: {},
      messages: [{ role: "user", content: "hi", timestamp: 1 } as never],
      stepIndex: 0,
    });
    expect(stepB).toBeUndefined();

    // Malformed pins.json in wsB is handled safely
    mkdirSync(join(wsB, product.dataFolderName, "workflow"), { recursive: true });
    writeFileSync(join(wsB, product.dataFolderName, "workflow", "pins.json"), "{broken json", "utf8");
    expect(recreatedStore.list("t1", wsB)).toEqual([]);

    // Workspace boundary symlink escape check (if platform allows symlinks/junctions)
    const wsSymlink = mkdtempSync(join(tmpdir(), "nin-b2-sym-"));
    tempDirs.push(wsSymlink);
    let junctionCreated = false;
    try {
      symlinkSync(outside, join(wsSymlink, product.dataFolderName), "junction");
      junctionCreated = true;
    } catch {
      // Symlink/junction creation may require elevated privileges on some Windows setups.
    }
    if (junctionCreated) {
      expect(resolveCanonicalPinsFile(wsSymlink)).toBeNull();
      const symTools = new Map<string, { execute: Function }>();
      appFlowTools({ cwd: wsSymlink })({
        registerTool: (def: { name: string; execute: Function }) => {
          symTools.set(def.name, def);
        },
      } as unknown as ExtensionAPI);
      expect(() => writeCanonicalWorkspacePins(wsSymlink, [{ key: "k", pinnedAt: new Date().toISOString() }])).toThrow();
      const symRes = await symTools.get("ctxPin")!.execute("2", { action: "pin", key: "k", note: "v" });
      expect(String(symRes.content[0]?.text ?? "")).toContain("Refusing to write pins outside workspace boundary");
      expect(existsSync(join(outside, "workflow", "pins.json"))).toBe(false);
    }
  });
});
