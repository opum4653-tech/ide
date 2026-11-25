 

















import { _electron as electron } from "playwright";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, existsSync } from "node:fs";
function mkdirSyncSafe(p) { try { mkdirSync(p, { recursive: true }); } catch {   } }
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const report = { steps: [], problems: [], pageErrors: [] };
const step = (name, ok, detail) => {
  report.steps.push({ step: name, ok: Boolean(ok), detail });
  if (!ok) report.problems.push(`${name}: ${JSON.stringify(detail)}`);
};

const userData = mkdtempSync(join(tmpdir(), "ob-r96-expert-link-"));
const agentDir = mkdtempSync(join(tmpdir(), "ob-r96-expert-agent-"));
 
 
const userAgentsDir = join(agentDir, "..", "user-agents-flat");
mkdirSyncSafe(userAgentsDir);

const app = await electron.launch({
  args: [`--user-data-dir=${userData}`, root],
  executablePath: join(root, "node_modules", ".bin", "electron"),
  cwd: root,
  timeout: 60_000,
  env: { ...process.env, ELECTRON_RENDERER_URL: "", NINIDE_DEBUG_UI: "0", NINIDE_AGENT_DIR: agentDir, NINIDE_USER_AGENTS_DIR: userAgentsDir },
});

try {
  const page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  page.on("pageerror", (e) => report.pageErrors.push(String(e).slice(0, 200)));
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, { timeout: 45_000 });

   
  await page.evaluate(() => {
    window.localStorage.setItem("ninide.onboarding.state", JSON.stringify({
      version: 1, status: "done", index: 2,
      steps: [{ id: "welcome", status: "done" }, { id: "first-task", status: "done" }, { id: "done", status: "done" }],
      startedAt: Date.now(), updatedAt: Date.now(), completedAt: Date.now(),
    }));
    window.localStorage.setItem("ninide.tour.state", "seen");
    window.localStorage.removeItem("expertsRoot");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, { timeout: 45_000 });
  await page.waitForTimeout(2000);

   
  const outcome = await page.evaluate(async () => {
    const invoke = window.api.invoke;
    const root = await invoke("experts_default_root");
    if (!root) return { error: "experts_default_root 返回空" };
    const catalog = await invoke("experts_load", { root: root ?? null });
    const experts = (catalog?.experts ?? []).map((e) => ({ plugin: e.plugin, agentName: e.agentName, type: e.type, title: e.title ?? e.name }));
    const linked = [];
    for (const expert of experts) {
      try {
        const count = await invoke("experts_link_agents", { root, plugin: expert.plugin, agentNames: null });
        linked.push({ plugin: expert.plugin, count });
      } catch (e) {
        linked.push({ plugin: expert.plugin, error: String(e) });
      }
    }
    return { root, experts, linked };
  });

  report.outcome = outcome;
  step("experts_default_root 非空", Boolean(outcome?.root), outcome?.root ?? null);
  step("catalog 至少 6 个起步专家", (outcome?.experts?.length ?? 0) >= 6, outcome?.experts?.length ?? 0);

   
   
   
   
  const agentsDir = userAgentsDir;
  const nestedDir = join(agentDir, "agents");
  const files = existsSync(agentsDir) ? readdirSync(agentsDir).filter((f) => f.endsWith(".md")).sort() : [];
  report.agentsDir = agentsDir;
  report.linkedFiles = files;
  report.nestedDir = nestedDir;
  report.nestedHasFiles = existsSync(nestedDir) && readdirSync(nestedDir).filter((f) => f.endsWith(".md")).length > 0;

   
  const expected = (outcome?.experts ?? []).map((e) => `${e.plugin}.md`);
  const missing = expected.filter((name) => !files.includes(name));
  step(`每个专家各自落盘(${expected.length} 个)`, missing.length === 0, { missing, files });

   
  step("不存在互相覆盖的 lead.md", !files.includes("lead.md"), files);
  step("链接落到扁平 user-agents 目录,而不是 <home>/agents", files.length > 0 && !report.nestedHasFiles, {
    flatCount: files.length,
    nestedCount: report.nestedHasFiles ? readdirSync(nestedDir).filter((f) => f.endsWith(".md")).length : 0,
  });

   
  const members = ["starter-clarifier.md", "starter-drafter.md", "starter-reviewer.md", "starter-finalizer.md"];
  const missingMembers = members.filter((name) => !files.includes(name));
  step("团队成员全部落盘", missingMembers.length === 0, missingMembers);

   
  const read = (name) => (existsSync(join(agentsDir, name)) ? readFileSync(join(agentsDir, name), "utf8") : "");
  const engineer = read("starter-software-engineer.md");
  const reviewer = read("starter-code-reviewer.md");
  step("软件工程师文件含自己的 prompt", engineer.includes("你是一名资深全栈工程师"), engineer.slice(0, 120));
  step("审查专家文件含自己的 prompt", reviewer.includes("你是一名严格的代码审查者"), reviewer.slice(0, 120));
  step("两个专家内容不互相覆盖", engineer.length > 200 && reviewer.length > 200 && engineer !== reviewer, { engineerLen: engineer.length, reviewerLen: reviewer.length });
  step("frontmatter name 与文件名一致", /name: starter-software-engineer\b/.test(engineer) && /name: starter-code-reviewer\b/.test(reviewer), null);

  step("无渲染异常", report.pageErrors.length === 0, report.pageErrors);
} finally {
  await app.close().catch(() => {});
}

report.ok = report.problems.length === 0;
console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);
