 



















import { _electron as electron } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const SHOT_DIR = "/tmp/ob-git-probe";
mkdirSync(SHOT_DIR, { recursive: true });

const log = (msg) => console.log(`[git-panel] ${msg}`);

 
const workspace = mkdtempSync(join(tmpdir(), "ob-git-probe-ws-"));
const git = (args) => execFileSync("git", args, { cwd: workspace, stdio: "pipe" });
writeFileSync(join(workspace, "README.md"), "line1\nline2\nline3\n");
git(["init", "-b", "main"]);
git(["config", "user.email", "probe@ninide.local"]);
git(["config", "user.name", "probe"]);
git(["add", "."]);
git(["commit", "-m", "init baseline"]);
writeFileSync(join(workspace, "README.md"), "line1\nCHANGED\nline3\n");  
writeFileSync(join(workspace, "untracked.txt"), "untracked\n");  
log(`workspace seeded: ${workspace}`);

 
const userData = mkdtempSync(join(tmpdir(), "ob-git-probe-ud-"));
const piAgentDir = join(userData, "pi-agent");
mkdirSync(piAgentDir, { recursive: true });
writeFileSync(join(piAgentDir, "models.json"), `${JSON.stringify({ providers: {} }, null, 2)}\n`, { mode: 0o600 });
writeFileSync(join(piAgentDir, "auth.json"), `${JSON.stringify({}, null, 2)}\n`, { mode: 0o600 });
 
 
writeFileSync(
  join(piAgentDir, "folder-trust.json"),
  `${JSON.stringify(
    {
      version: 1,
      entries: [ROOT, workspace].map((cwd) => ({ cwd, trusted: true, decidedAt: new Date().toISOString() })),
    },
    null,
    2,
  )}\n`,
  { mode: 0o600 },
);

const childEnv = {
  ...process.env,
  ELECTRON_RENDERER_URL: "",
  PI_CODING_AGENT_DIR: piAgentDir,
  NINIDE_DEBUG_UI: "0",
  NINIDE_HARNESS_FILE: "",
};

const checks = [];
function record(id, label, ok, detail = "") {
  checks.push({ id, ok });
  log(`${ok ? "PASS" : "FAIL"}  ${id}  ${label}${detail ? ` — ${detail}` : ""}`);
}

let app;
let page;
const rendererErrors = [];

try {
  log("launching Electron…");
  app = await electron.launch({
    args: [`--user-data-dir=${userData}`, ROOT],
    executablePath: process.env.NINIDE_ELECTRON_PATH ?? join(ROOT, "node_modules", ".bin", "electron"),
    cwd: ROOT,
    timeout: 90_000,
    env: childEnv,
  });
  page = await app.firstWindow();
  page.on("console", (m) => {
    if (m.type() === "error") rendererErrors.push(String(m.text()).slice(0, 300));
  });
  page.on("pageerror", (e) => rendererErrors.push(String(e.message).slice(0, 300)));
  await page.locator("#root").waitFor({ state: "attached", timeout: 60_000 });
  await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, { timeout: 30_000 });
  log("app ready");
  await page.waitForTimeout(2500);
  await page.click("[data-testid='onboarding-wizard'] [aria-label='关闭引导']", { timeout: 2500 }).catch(() => {});

  const invoke = (channel, args) =>
    page.evaluate(({ channel: ch, args: a }) => window.api.invoke(ch, a), { channel, args });

   
  const st0 = await invoke("git:status", { cwd: workspace });
  const shapeOk =
    st0?.isRepo === true &&
    st0?.branch === "main" &&
    st0?.entries?.length === 2 &&
    st0.entries.some((e) => e.path === "README.md" && e.y === "M") &&
    st0.entries.some((e) => e.path === "untracked.txt" && e.x === "?");
  record("G0", "git:status 信任门 + porcelain 解析", shapeOk, JSON.stringify(st0)?.slice(0, 220));

  await invoke("git:stage", { cwd: workspace, paths: ["untracked.txt"] });
  const st1 = await invoke("git:status", { cwd: workspace });
  const stagedOk = st1.entries.some((e) => e.path === "untracked.txt" && e.x === "A");
  record("G5", "git:stage 暂存未跟踪文件", stagedOk, JSON.stringify(st1?.entries)?.slice(0, 160));

  const committed = await invoke("git:commit", { cwd: workspace, message: "probe: git panel commit" });
  const log1 = await invoke("git:log", { cwd: workspace, limit: 5 });
  const commitOk =
    typeof committed?.hash === "string" &&
    committed.hash.length >= 4 &&
    log1?.commits?.some((c) => c.subject === "probe: git panel commit");
  record("G6", "git:commit + git:log 新提交可见", commitOk, `hash=${committed?.hash}`);
  const st2 = await invoke("git:status", { cwd: workspace });
  const cleanOk = !st2.entries.some((e) => e.path === "untracked.txt");
  record("G6b", "提交后该文件离开状态列表", cleanOk);

   
   
  const repoStatus = await invoke("git:status", { cwd: ROOT });
  const repoEntries = repoStatus?.entries ?? [];
  record(
    "A0",
    "本仓库工作区状态可读(UI 数据源)",
    repoStatus?.isRepo === true && repoEntries.length > 0,
    `${repoEntries.length} 个条目`,
  );
   
  const modified = repoEntries.find((e) => e.y === "M");

   
  const sessionRow = page.locator(".sidebar__conv").first();
  await sessionRow.waitFor({ state: "visible", timeout: 20_000 });
  await sessionRow.click();
  await page.waitForTimeout(1500);
  log("session selected");

   
  const fileTreeBtn = page.getByRole("button", { name: "工作区文件树" });
  await fileTreeBtn.click({ timeout: 15_000 });
  await page.locator(".tool-side-panel").waitFor({ state: "visible", timeout: 10_000 });
  log("side panel open");
  await page.waitForTimeout(1500);

  const pill = page.locator(".view-selector__pill");
  await pill.click({ timeout: 10_000 });
  await page.locator(".view-selector__menu").waitFor({ state: "visible", timeout: 5_000 });
  const optionLabels = await page.locator(".view-selector__option").allInnerTexts();
  log(`view options: [${optionLabels.join(", ")}]`);

  const changesOption = page.getByRole("option", { name: "变更" });
  let appeared = true;
  try {
    await changesOption.waitFor({ state: "visible", timeout: 10_000 });
  } catch {
    appeared = false;
    await page.screenshot({ path: join(SHOT_DIR, "view-selector.png") });
  }
  record("G1", "「变更」视图在有 git 改动时可见", appeared);
  if (!appeared) throw new Error("变更选项未出现");
  await changesOption.click();
  await page.locator(".git-panel").waitFor({ state: "visible", timeout: 10_000 });
  await page.screenshot({ path: join(SHOT_DIR, "git-panel.png") });

  const panelText = await page.locator(".git-panel").innerText();
  const branchOk = panelText.includes(repoStatus.branch);
  record("G3", `分支名真实显示(${repoStatus.branch})`, branchOk);

  const listedCount = await page.locator(".git-panel .artifacts-list__item").count();
  record(
    "G2",
    "git 状态条目真实渲染",
    modified ? listedCount > 0 : listedCount === 0,
    `面板 ${listedCount} 行 / 仓库 ${repoEntries.length} 条`,
  );

  if (modified) {
    await page
      .locator(".git-panel .artifacts-list__main")
      .filter({ hasText: modified.path.split("/").pop() })
      .first()
      .click();
    await page.locator(".git-diff__patch").waitFor({ state: "visible", timeout: 10_000 });
    const patch = await page.locator(".git-diff__patch").innerText();
    const diffOk = patch.includes("@@") || patch.includes("+") || patch.includes("-");
    record("G4", "git diff 内容渲染", diffOk && !patch.includes("git.noDiff"), patch.slice(0, 100).replace(/\n/g, "⏎"));
    await page.screenshot({ path: join(SHOT_DIR, "git-diff.png") });
  } else {
    record("G4", "git diff 内容渲染", true, "(本仓库无工作区已修改文件,跳过)");
  }

   
  const reactErrors = rendererErrors.filter((e) => /Minified React error|React error/i.test(e));
  record("G7", "渲染层零 React 错误", reactErrors.length === 0, reactErrors.slice(0, 3).join(" | "));
} catch (error) {
  const message = String(error?.message ?? error).slice(0, 600);
  log(`PROBE ERROR: ${message}`);
  try {
    await page?.screenshot({ path: join(SHOT_DIR, "probe-error.png") });
  } catch {}
  record("PROBE", "探针完成(无异常)", false, message);
} finally {
  try {
    await app?.close();
  } catch {}
  try {
    rmSync(userData, { recursive: true, force: true });
    rmSync(workspace, { recursive: true, force: true });
  } catch {}
}

const failed = checks.filter((c) => !c.ok);
console.log(
  `\n[git-panel] ${checks.length - failed.length}/${checks.length} checks passed. Screenshots: ${SHOT_DIR}`,
);
process.exit(failed.length > 0 ? 1 : 0);
