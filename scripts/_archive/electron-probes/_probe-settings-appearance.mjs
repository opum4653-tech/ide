 














import { _electron as electron } from "playwright";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const userData = mkdtempSync(join(tmpdir(), "ob-appearance-"));
mkdirSync(join(userData, "pi-agent"), { recursive: true });

const app = await electron.launch({
  args: [`--user-data-dir=${userData}`, ROOT],
  executablePath: join(ROOT, "node_modules", ".bin", "electron"),
  timeout: 30_000,
});
const page = await app.firstWindow({ timeout: 30_000 });
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(String(e.message).slice(0, 200)));

 
await page.waitForTimeout(15_000);
await page
  .click("[data-testid='onboarding-wizard'] [aria-label='关闭引导']", { timeout: 1500 })
  .catch(() => {});
await page.waitForTimeout(1500);

const readBodyText = () => page.evaluate(() => document.body.innerText.slice(0, 4000));
const beforeText = await readBodyText();

await page.click(".sidebar__icon-btn[aria-label='设置']");
await page.waitForTimeout(1500);
await page.evaluate(() => {
  const items = Array.from(document.querySelectorAll(".settings-navigation__item"));
  const target = items.find((el) => (el.textContent ?? "").includes("个性化"));
  if (target) target.click();
});
await page.waitForTimeout(1200);

 
const readSlots = () =>
  page.evaluate(() => {
    const core = window.__ob_slotcore;
    if (!core) return null;
    const pick = (name) => {
      const row = core.snapshot().find((r) => r.name === name);
      return row ? { kind: row.kind, entries: row.entries, registrants: row.registrants } : null;
    };
    return {
      language: pick("settings.appearance.language"),
      theme: pick("settings.appearance.theme"),
    };
  });

 
const readSelector = () =>
  page.evaluate(() => {
    const select = document.querySelector("select.settings-select");
    return {
      found: !!select,
      value: select ? select.value : null,
      options: select ? Array.from(select.options).map((o) => o.value) : [],
      stored: window.localStorage.getItem("ninide:locale"),
    };
  });

const result = {
  slots: await readSlots(),
  before: await readSelector(),
  after: null,
  text: {},
  pageErrors,
  ok: true,
};

const switched = await page.evaluate(() => {
  const select = document.querySelector("select.settings-select");
  if (!select) return false;
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLSelectElement.prototype,
    "value",
  )?.set;
  setter?.call(select, "en-US");
  select.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
});
await page.waitForTimeout(1200);

result.switched = switched;
result.after = await readSelector();
const afterText = await readBodyText();

 
const lines = (text) =>
  new Set(
    text
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean),
  );
const beforeLines = lines(beforeText);
const afterLines = lines(afterText);
const added = [...afterLines].filter((l) => !beforeLines.has(l));
const removed = [...beforeLines].filter((l) => !afterLines.has(l));

result.text = { added: added.slice(0, 40), removed: removed.slice(0, 40) };

 





const TEXT_PAIRS = [
  ["权限模式", "Permission Mode"],
  ["始终询问", "Always Ask"],
  ["计划模式", "Plan Mode"],
  ["关于 NinIDE", "About NinIDE"],
];
const flipped = TEXT_PAIRS.filter(
  ([zh, en]) => !afterLines.has(zh) && !beforeLines.has(en) && added.includes(en),
);
result.text.flipped = flipped.map(([zh, en]) => `${zh} → ${en}`);

result.ok =
  result.slots !== null &&
  result.slots.language?.entries === 1 &&
  result.slots.language?.kind === "single" &&
  result.slots.language?.registrants?.[0] === "@ninide/ui-settings" &&
  result.slots.theme?.entries === 1 &&
  result.slots.theme?.registrants?.[0] === "@ninide/ui-settings" &&
  result.before.found === true &&
  result.before.options.join(",") === "zh-CN,en-US" &&
  result.before.value === "zh-CN" &&
  switched === true &&
  result.after.value === "en-US" &&
  result.after.stored === "en-US" &&
  flipped.length > 0 &&
  pageErrors.length === 0;

console.log(JSON.stringify(result, null, 2));
await app.close();
process.exit(result.ok ? 0 : 1);
