import { afterEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  findOutputStyle,
  listOutputStyles,
  renderOutputStyleSection,
  resolveActiveOutputStyle,
} from "../../../node/resources/outputStyles";

const tempDirs: string[] = [];

async function makeWorkspace(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "output-styles-"));
  tempDirs.push(dir);
  return dir;
}

async function writeStyle(dir: string, file: string, content: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, file), content, "utf8");
}

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

describe("outputStyles", () => {
  it("lists the five built-in styles", async () => {
    const styles = await listOutputStyles();
    const names = styles.filter((style) => style.source === "builtin").map((style) => style.name);
    expect(names).toEqual(expect.arrayContaining(["Default", "Proactive", "Concise", "Explanatory", "Learning"]));
  });

  it("loads project styles with frontmatter and nearest folder wins", async () => {
    const root = await makeWorkspace();
    await mkdir(join(root, ".git"));
    const styleDir = join(root, ".claude", "output-styles");
    await writeStyle(styleDir, "diagrams.md", "---\nname: Diagrams First\ndescription: Lead with a diagram\nkeep-coding-instructions: true\n---\n\nStart with a diagram.\n");
    const nested = join(root, "packages", "app");
    await mkdir(nested, { recursive: true });
    await writeStyle(join(nested, ".claude", "output-styles"), "diagrams.md", "---\nname: Diagrams First\ndescription: Nested override\n---\n\nNested instructions.\n");

    const found = await findOutputStyle("diagrams first", nested);
    expect(found?.source).toBe("project");
    expect(found?.description).toBe("Nested override");
    expect(found?.instructions).toBe("Nested instructions.");
    expect(found?.keepCodingInstructions).toBe(false);
  });

  it("loads a style with broken frontmatter under its file name", async () => {
    const root = await makeWorkspace();
    await writeStyle(join(root, ".claude", "output-styles"), "plain.md", "---\nname: [broken\n---\n\nKeep it short.\n");
    const found = await findOutputStyle("plain", root);
    expect(found?.name).toBe("plain");
    expect(found?.instructions).toContain("Keep it short.");
  });

  it("resolves the active style from project settings over user settings", async () => {
    const root = await makeWorkspace();
    await mkdir(join(root, ".git"));
    await writeStyle(join(root, ".claude", "output-styles"), "custom.md", "---\nname: Custom\n---\n\nBe brief.\n");
    await writeStyle(join(root, ".claude", "settings.json").replace(/settings\.json$/, ""), "settings.json", JSON.stringify({ outputStyle: "Concise" }));
    const active = await resolveActiveOutputStyle(root);
    expect(active.name).toBe("Concise");
    await writeFile(join(root, ".claude", "settings.local.json"), JSON.stringify({ outputStyle: "Custom" }), "utf8");
    const localActive = await resolveActiveOutputStyle(root);
    expect(localActive.name).toBe("Custom");
  });

  it("renders the style section and skips Default", async () => {
    const custom = await findOutputStyle("Concise");
    expect(custom).toBeDefined();
    const rendered = renderOutputStyleSection(custom!);
    expect(rendered).toContain('<outputStyle name="Concise">');
    expect(rendered).toContain("Keep the default software-engineering workflow guidance");
    const fallback = await resolveActiveOutputStyle();
    expect(renderOutputStyleSection({ ...fallback, name: "Default", instructions: "", source: "builtin", keepCodingInstructions: true })).toBe("");
  });
});
