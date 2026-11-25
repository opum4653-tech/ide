 




















import { _electron as electron } from "playwright";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const root = "/Users/louloulin/appx/NinIDE";
const userData = mkdtempSync(join(tmpdir(), "ob-onboarding-persist-"));
const KEY = "ninide.onboarding.state";

const report = {
  schema: "ninide.probe.r62-onboarding-persistence.v1",
  ok: false,
  userData,
  runs: {},
  pageErrors: [],
};

async function launch() {
  const app = await electron.launch({
    args: [`--user-data-dir=${userData}`, root],
    executablePath: join(root, "node_modules", ".bin", "electron"),
    cwd: root,
    timeout: 60_000,
    env: { ...process.env, ELECTRON_RENDERER_URL: "", NINIDE_DEBUG_UI: "0" },
  });
  const page = await app.firstWindow();
  page.on("pageerror", (e) => report.pageErrors.push(String(e?.message ?? e).slice(0, 300)));
  await page.waitForLoadState("domcontentloaded", { timeout: 30_000 });
  await page.waitForFunction(() => Boolean(window.api?.apiVersion === 1), undefined, {
    timeout: 40_000,
  });
  await page.waitForTimeout(1200);
  return { app, page };
}

 






async function observeBoot(page, ms = 4000) {
  const deadline = Date.now() + ms;
  let everVisible = false;
  let closeButtonPresent = false;
  while (Date.now() < deadline) {
    const snap = await page.evaluate(() => ({
      visible: Boolean(document.querySelector("[data-testid='onboarding-wizard']")),
      close: Boolean(document.querySelector("[data-testid='onboarding-close']")),
    })).catch(() => ({ visible: false, close: false }));
    if (snap.visible) everVisible = true;
    if (snap.close) closeButtonPresent = true;
    if (everVisible && closeButtonPresent) break;
    await page.waitForTimeout(150);
  }
  return { everVisible, closeButtonPresent };
}

const snapshot = (page) =>
  page.evaluate((key) => {
    let raw = null;
    try {
      raw = window.localStorage.getItem(key);
    } catch {
      raw = "(unavailable)";
    }
    return {
      wizard: Boolean(document.querySelector("[data-testid='onboarding-wizard']")),
      tour: Boolean(
        document.querySelector("[data-testid='tour-modal']") ||
          document.querySelector("[data-testid='tour-spotlight']"),
      ),
      state: raw,
    };
  }, KEY);

let app1;
let app2;
try {
   
  const r1 = await launch();
  app1 = r1.app;
  report.runs.run1 = { page: "ok" };
  const boot1 = await observeBoot(r1.page);
  report.runs.run1.everVisible = boot1.everVisible;
  report.runs.run1.closeButtonPresent = boot1.closeButtonPresent;

   
   
  const closeBtn = r1.page.locator("[data-testid='onboarding-close']");
  if ((await closeBtn.count()) > 0) {
    await closeBtn.click({ timeout: 5000 }).catch(() => {});
    await r1.page.waitForTimeout(900);
  } else {
     
    await r1.page.waitForTimeout(600);
  }
  report.runs.run1.afterDismiss = await snapshot(r1.page);
  await app1.close();

   
  const r2 = await launch();
  app2 = r2.app;
  report.runs.run2 = { page: "ok" };
  report.runs.run2.onBoot = await snapshot(r2.page);
  await app2.close();

  const status1 = (() => {
    try {
      return JSON.parse(report.runs.run1.afterDismiss.state ?? "null")?.status ?? null;
    } catch {
      return null;
    }
  })();
  const status2 = (() => {
    try {
      return JSON.parse(report.runs.run2.onBoot.state ?? "null")?.status ?? null;
    } catch {
      return null;
    }
  })();
  report.statusAfterDismiss = status1;
  report.statusOnSecondBoot = status2;
  report.ok =
    report.runs.run1.everVisible === true &&
    report.runs.run1.closeButtonPresent === true &&
    report.runs.run1.afterDismiss.wizard === false &&
    (status1 === "dismissed" || status1 === "done") &&
    report.runs.run2.onBoot.wizard === false &&
    report.pageErrors.length === 0;
} catch (error) {
  report.error = String(error?.message ?? error).slice(0, 800);
  for (const a of [app1, app2]) {
    try {
      await a?.close();
    } catch {
       
    }
  }
}

console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);
