import { afterEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  listManagedAgentFiles,
  managedRootDir,
  mergeSettingsScopes,
  readManagedInstructions,
  readManagedSettings,
  resolveScopedSettings,
} from "../../../node/resources/managed";
import { findOutputStyle, resolveActiveOutputStyle } from "../../../node/resources/outputStyles";
import { resolveStatusLineConfig } from "../../../node/resources/statusLineConfig";

const tempDirs: string[] = [];
const originalManaged = process.env.NINSOR_MANAGED_DIR;

async function makeDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  if (originalManaged === undefined) delete process.env.NINSOR_MANAGED_DIR;
  else process.env.NINSOR_MANAGED_DIR = originalManaged;
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

describe("managed root", () => {
  it("resolves per-OS paths and honors NINSOR_MANAGED_DIR", () => {
    expect(managedRootDir({ NINSOR_MANAGED_DIR: "/tmp/custom" }, "linux")).toBe(resolve("/tmp/custom"));
    expect(managedRootDir({ ProgramData: "D:\\CorpData" }, "win32")).toContain("CorpData");
    expect(managedRootDir({}, "darwin")).toContain("Library");
    expect(managedRootDir({ NINSOR_MANAGED_DIR: "" }, "linux").toLowerCase()).toContain("ninsor");
  });
});

describe("managed settings precedence", () => {
  it("applies managed > local > project > user", () => {
    const merged = mergeSettingsScopes({
      user: { outputStyle: "Concise", theme: "dark" },
      project: { outputStyle: "Explanatory" },
      local: { outputStyle: "Learning" },
      managed: { outputStyle: "Proactive" },
    });
    expect(merged.outputStyle).toBe("Proactive");
    expect(merged.theme).toBe("dark");
  });

  it("keeps the stricter true value from any scope for security keys", () => {
    const merged = mergeSettingsScopes({
      user: { permissions: { blockReadsOutsideWorkingDirectories: true } },
      managed: { permissions: { blockReadsOutsideWorkingDirectories: false }, disableRemoteControl: false },
      project: { disableRemoteControl: true },
    });
    expect((merged.permissions as Record<string, unknown>).blockReadsOutsideWorkingDirectories).toBe(true);
    expect(merged.disableRemoteControl).toBe(true);
  });

  it("reads managed settings and reports invalid JSON without values", async () => {
    const root = await makeDir("managed-");
    process.env.NINSOR_MANAGED_DIR = root;
    expect(await readManagedSettings(root)).toEqual({ values: {}, valid: true });
    await writeFile(join(root, "managed-settings.json"), "{not json", "utf8");
    expect(await readManagedSettings(root)).toEqual({ values: {}, valid: false });
    await writeFile(join(root, "managed-settings.json"), JSON.stringify({ outputStyle: "Concise" }), "utf8");
    expect(await readManagedSettings(root)).toEqual({ values: { outputStyle: "Concise" }, valid: true });
  });

  it("lets managed outputStyle and statusLine override project settings", async () => {
    const root = await makeDir("managed-");
    const workspace = await makeDir("managed-ws-");
    process.env.NINSOR_MANAGED_DIR = root;
    await mkdir(join(workspace, ".git"));
    await mkdir(join(workspace, ".claude"), { recursive: true });
    await writeFile(join(workspace, ".claude", "settings.local.json"), JSON.stringify({
      outputStyle: "Learning",
      statusLine: { type: "command", command: "echo local" },
    }), "utf8");
    await writeFile(join(root, "managed-settings.json"), JSON.stringify({
      outputStyle: "Concise",
      statusLine: { type: "command", command: "echo managed", padding: 2 },
    }), "utf8");
    const active = await resolveActiveOutputStyle(workspace);
    expect(active.name).toBe("Concise");
    const statusLine = await resolveStatusLineConfig(workspace);
    expect(statusLine?.command).toBe("echo managed");
    expect(statusLine?.padding).toBe(2);
  });

  it("merges managed settings with project files through resolveScopedSettings", async () => {
    const root = await makeDir("managed-");
    const workspace = await makeDir("managed-ws-");
    process.env.NINSOR_MANAGED_DIR = root;
    const userFile = join(root, "user-settings.json");
    await writeFile(userFile, JSON.stringify({ outputStyle: "Concise" }), "utf8");
    await writeFile(join(root, "managed-settings.json"), JSON.stringify({ outputStyle: "Proactive" }), "utf8");
    const settings = await resolveScopedSettings(workspace, userFile);
    expect(settings.outputStyle).toBe("Proactive");
  });
});

describe("managed instructions and agents", () => {
  it("loads managed CLAUDE.md and skips oversized files", async () => {
    const root = await makeDir("managed-");
    expect(await readManagedInstructions(root)).toBe("");
    await writeFile(join(root, "CLAUDE.md"), "Follow the company rules.", "utf8");
    expect(await readManagedInstructions(root)).toBe("Follow the company rules.");
    expect(await readManagedInstructions(root, 5)).toBe("");
  });

  it("lists managed agent files and managed output styles", async () => {
    const root = await makeDir("managed-");
    process.env.NINSOR_MANAGED_DIR = root;
    await mkdir(join(root, "agents"), { recursive: true });
    await writeFile(join(root, "agents", "reviewer.md"), "---\nname: reviewer\ndescription: Managed reviewer\n---\n\nCheck every change.\n", "utf8");
    const files = await listManagedAgentFiles(root);
    expect(files).toHaveLength(1);
    expect(files[0]?.content).toContain("Check every change.");
    await mkdir(join(root, "output-styles"), { recursive: true });
    await writeFile(join(root, "output-styles", "company.md"), "---\nname: Company\n---\n\nUse company tone.\n", "utf8");
    const style = await findOutputStyle("company");
    expect(style?.source).toBe("managed");
  });
});
