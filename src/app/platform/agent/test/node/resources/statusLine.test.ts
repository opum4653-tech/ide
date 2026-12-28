import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  buildStatusLineInput,
  resetStatusLineService,
  runStatusLineCommand,
  sanitizeStatusLineOutput,
} from "../../../node/resources/statusLineService";
import { parseStatusLineConfig } from "../../../node/resources/statusLineConfig";

const tempDirs: string[] = [];

afterEach(async () => {
  resetStatusLineService();
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

describe("statusLine config", () => {
  it("accepts a valid command config and limits numeric fields", () => {
    expect(parseStatusLineConfig({ type: "command", command: " echo hi ", padding: 50, refreshInterval: 0 })).toEqual({
      type: "command",
      command: "echo hi",
      padding: 20,
    });
    expect(parseStatusLineConfig({ type: "command", command: "echo hi", padding: 2, refreshInterval: 5 })).toEqual({
      type: "command",
      command: "echo hi",
      padding: 2,
      refreshInterval: 5,
    });
  });

  it("rejects missing or invalid fields", () => {
    expect(parseStatusLineConfig({ type: "script", command: "echo hi" })).toBeUndefined();
    expect(parseStatusLineConfig({ type: "command", command: "   " })).toBeUndefined();
    expect(parseStatusLineConfig(null)).toBeUndefined();
  });
});

describe("statusLine input and output", () => {
  it("builds the Claude-style input shape", () => {
    const input = buildStatusLineInput({
      cwd: "C:/work/demo",
      sessionId: "s1",
      modelId: "claude-sonnet",
      modelDisplayName: "Sonnet",
      usedPercentage: 42,
      costUsd: 0.5,
      version: "1.0.0",
      outputStyle: "Concise",
    });
    expect(input.cwd).toBe(resolve("C:/work/demo"));
    expect(input.session_id).toBe("s1");
    expect((input.model as Record<string, unknown>).display_name).toBe("Sonnet");
    expect((input.workspace as Record<string, unknown>).current_dir).toBe(resolve("C:/work/demo"));
    expect((input.context_window as Record<string, unknown>).used_percentage).toBe(42);
    expect((input.output_style as Record<string, unknown>).name).toBe("Concise");
  });

  it("strips ANSI, control characters, and keeps output on one line", () => {
    const raw = "\u001b[32m[Opus]\u001b[0m 50% context\n\n\u001b]0;title\u0007done\u0000";
    expect(sanitizeStatusLineOutput(raw)).toBe("[Opus] 50% context done");
    expect(sanitizeStatusLineOutput("a".repeat(300)).length).toBeLessThanOrEqual(240);
  });

  it("runs a command with JSON on stdin", async () => {
    const dir = await mkdtemp(join(tmpdir(), "statusline-"));
    tempDirs.push(dir);
    await mkdir(join(dir, ".git"));
    const result = await runStatusLineCommand(
      `node -e "let s='';process.stdin.on('data',c=>s+=c).on('end',()=>{const d=JSON.parse(s);console.log('ok:'+d.session_id)})"`,
      { session_id: "abc" },
      dir,
    );
    expect(result.ok).toBe(true);
    expect(result.text).toBe("ok:abc");
  });

  it("reports a non-zero exit and timeout as errors", async () => {
    const dir = await mkdtemp(join(tmpdir(), "statusline-"));
    tempDirs.push(dir);
    const failed = await runStatusLineCommand('node -e "process.exit(2)"', {}, dir);
    expect(failed.ok).toBe(false);
    expect(failed.text).toBe("");
    const timedOut = await runStatusLineCommand('node -e "setTimeout(()=>{},5000)"', {}, dir, 100);
    expect(timedOut.ok).toBe(false);
    expect(timedOut.error).toContain("timed out");
  });
});
