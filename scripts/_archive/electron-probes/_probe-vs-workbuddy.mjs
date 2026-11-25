 











import { _electron as electron } from "playwright";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const userData = mkdtempSync(join(tmpdir(), "ob-vs-wb-"));
mkdirSync(join(userData, "pi-agent"), { recursive: true });

console.log("[probe-vs-workbuddy] launching electron...");
const app = await electron.launch({
  args: [`--user-data-dir=${userData}`, ROOT, "--enable-logging"],
  executablePath: join(ROOT, "node_modules", ".bin", "electron"),
  timeout: 30_000,
});

const pageErrors = [];
const page = await app.firstWindow({ timeout: 30_000 });
page.on("pageerror", (err) => pageErrors.push(err.message));

 
 
await page.waitForTimeout(15_000);
try {
  await page.waitForSelector(".status-bar", { timeout: 15_000 });
} catch {
   
}

const results = {};
let failed = 0;
function check(name, value, expect) {
  const ok = value === expect;
  results[name] = { value, expect, ok };
  if (!ok) failed += 1;
}

async function clickNav(label) {
  const tab = page.locator(`.sidebar button:has-text("${label}")`).first();
  await tab.click({ timeout: 5_000 });
  await page.waitForTimeout(1_500);
}

 
const home = await page.evaluate(() => ({
  rightPanelExists: !!document.querySelector(".app__right-panel, .home-overview-panel"),
  statusBarExists: !!document.querySelector(".status-bar"),
  statusItems: document.querySelectorAll(".status-bar__mode, .status-bar__model, .status-bar__workspace, .status-bar__network").length,
}));
check("rightPanelExists", home.rightPanelExists, true);
check("statusBarExists", home.statusBarExists, true);
check("statusItems", home.statusItems, 4);

 
await clickNav("项目");
const project = await page.evaluate(() => ({
  templatesPanelExists: !!document.querySelector(".project-templates-panel"),
  templateCards: document.querySelectorAll(".project-template-card").length,
}));
check("projectTemplatesPanelExists", project.templatesPanelExists, true);
check("projectTemplates", project.templateCards, 5);

 
await clickNav("专家·技能·连接器");
const experts = await page.evaluate(() => ({
  expertsGridExists: !!document.querySelector(".experts-grid"),
  expertCards: document.querySelectorAll(".expert-card").length,
}));
check("expertsGridExists", experts.expertsGridExists, true);
check("experts", experts.expertCards, 9);

console.log("\n[probe-vs-workbuddy] ===== RESULTS =====");
console.log(JSON.stringify(results, null, 2));
console.log(`pageErrors: ${pageErrors.length}`);
if (pageErrors.length > 0) {
  console.log(pageErrors.slice(0, 5).join("\n"));
}

await app.close();
if (failed > 0 || pageErrors.length > 0) {
  console.error(`[probe-vs-workbuddy] FAIL: ${failed} assertion(s) failed; ${pageErrors.length} pageErrors`);
  process.exit(1);
}
console.log("[probe-vs-workbuddy] PASS");
