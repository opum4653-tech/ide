 


















import { _electron as electron } from "playwright";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const root = "/Users/louloulin/appx/NinIDE";
const report = { steps: [], ok: false, pageErrors: [] };
const step = (name, ok, detail) =>
  report.steps.push({ step: name, ok: Boolean(ok), detail });

const userData = mkdtempSync(join(tmpdir(), "ob-r66-"));
const app = await electron.launch({
  args: [`--user-data-dir=${userData}`, root],
  executablePath: join(root, "node_modules", ".bin", "electron"),
  cwd: root,
  timeout: 60000,
  env: { ...process.env, ELECTRON_RENDERER_URL: "", NINIDE_DEBUG_UI: "0" },
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  const page = await app.firstWindow();
  page.on("pageerror", (e) => report.pageErrors.push(String(e?.message ?? e)));
  await page.waitForLoadState("domcontentloaded", { timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, { timeout: 40000 });

  await page.evaluate(() => {
    try {
      const done = JSON.stringify({
        version: 1, status: "done", index: 0, steps: [],
        startedAt: Date.now(), updatedAt: Date.now(), completedAt: Date.now(),
      });
      window.localStorage.setItem("ninide.onboarding.state", done);
      window.localStorage.setItem("ninide.tour.state", "seen");
    } catch {   }
  }).catch(() => {});
  await sleep(2500);

   
   
   
  const bundleHasLazyFileTree = await page.evaluate(async () => {
     
     
    return Array.from(document.scripts)
      .map((s) => s.src)
      .filter(Boolean)
      .some((src) => /assets\/index-.*\.js$/.test(src));
  });
  step("renderer bundle 已加载", bundleHasLazyFileTree);

   
   
  const { existsSync, readFileSync } = await import("node:fs");
  const { execSync } = await import("node:child_process");
  let lazyFileTreeInBundle = false;
  let filesTreeInBundle = false;
  let lazyFileTreeInSource = false;
  try {
    const indexJs = execSync("ls dist/renderer/assets/index-*.js", { cwd: root, encoding: "utf8" }).trim().split("\n")[0];
    const bundle = readFileSync(join(root, indexJs), "utf8");
    lazyFileTreeInBundle = bundle.includes("LazyFileTree");
    filesTreeInBundle = bundle.includes('"files.tree"') || bundle.includes("files.tree");
  } catch (e) {
    report.bundleError = String(e?.message ?? e);
  }
   
  lazyFileTreeInSource = existsSync(join(root, "src/ninide/workbench/ui/ninide-ui-files-tree/src/components/LazyFileTree.tsx"));
  step("LazyFileTree 在 renderer bundle 中", lazyFileTreeInBundle);
  step("'files.tree' slot 字符串在 bundle 中", filesTreeInBundle);
  step("LazyFileTree 源文件存在", lazyFileTreeInSource);

   
  const extPointsDoc = readFileSync(join(root, "docs/EXTENSION_POINTS.md"), "utf8");
  const extPointsOk = extPointsDoc.includes("files.tree") && /files\.tree.*?✅ ok/.test(extPointsDoc.split("\n").join(" "));
  step("docs/EXTENSION_POINTS.md 把 files.tree 标记为 ok", extPointsOk, {
    snippet: extPointsDoc.split("\n").find((l) => l.includes("files.tree"))?.slice(0, 200),
  });

  report.ok = report.pageErrors.length === 0 && report.steps.every((s) => s.ok);
} catch (error) {
  report.error = String(error?.message ?? error);
} finally {
  await app.close().catch(() => {});
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.ok ? 0 : 1);
}
