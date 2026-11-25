#!/usr/bin/env node
 
 
 
 
 
 
 
 
 
 
 
 
 
 
 
 
import { _electron } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { scrubProviderCredentials } from "../lib/e2e-credentials.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT_DIR = join(ROOT, "docs/screenshots");
const VIEWPORT = { width: 1440, height: 900 };

 
const MAX_FLAT_SHARE = 0.9;
 
const MIN_TEXT_LENGTH = 120;

const problems = [];

 







const assertNotBlank = (file) => {
  let histogram;
  try {
    histogram = execFileSync("magick", [file, "-format", "%c", "-depth", "8", "histogram:info:-"], {
      encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
    });
  } catch {
    console.warn(`  ! magick unavailable — skipped blank-frame check for ${file}`);
    return;
  }
  let top = 0;
  let total = 0;
  for (const line of histogram.split("\n")) {
    const count = Number(line.trim().split(":")[0]);
    if (!Number.isFinite(count)) continue;
    total += count;
    if (count > top) top = count;
  }
  const share = total ? top / total : 1;
  if (share > MAX_FLAT_SHARE) {
    problems.push(`${file}: ${(share * 100).toFixed(1)}% of pixels are one colour — blank render`);
  }
  return share;
};

const capture = async (page, name, prepare) => {
  if (prepare) await prepare();
  await page.waitForTimeout(600);  
  const text = await page.evaluate(() => document.body.innerText.trim().length);
  if (text < MIN_TEXT_LENGTH) {
    problems.push(`${name}: renderer shows only ${text} chars of text — not rendered`);
  }
  const file = join(OUT_DIR, name);
  await page.screenshot({ path: file });
  const share = assertNotBlank(file);
  const flat = share === undefined ? "?" : `${(share * 100).toFixed(1)}% flat`;
  console.log(`✓ ${name}  (${text} chars text, ${flat})`);
};

mkdirSync(OUT_DIR, { recursive: true });
const userData = mkdtempSync(join(tmpdir(), "ninide-shots-"));

const app = await _electron.launch({
  args: [`--user-data-dir=${userData}`, ROOT, "--disable-gpu"],
  executablePath: process.env.NINIDE_ELECTRON_PATH ?? join(ROOT, "node_modules/.bin/electron"),
  cwd: ROOT,
  timeout: 60_000,
  env: {
    ...scrubProviderCredentials(process.env),
    ELECTRON_RENDERER_URL: "",  
    PI_CODING_AGENT_DIR: join(userData, "pi-agent"),
    NINIDE_DEBUG_UI: "0",
    NINIDE_HARNESS_FILE: "",
  },
});

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => problems.push(`uncaught renderer error: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`console error: ${message.text().slice(0, 200)}`);
  });

  await page.waitForLoadState("domcontentloaded", { timeout: 30_000 });
  await page.locator("#root").waitFor({ state: "attached", timeout: 30_000 });

   
   
   
  await app.evaluate(async ({ BrowserWindow }, size) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.setBounds({ x: 0, y: 0, ...size });
  }, VIEWPORT);

   
   
  await page.locator("textarea.wb-composer__input").waitFor({ state: "visible", timeout: 30_000 });

  await capture(page, "desktop-main.png");

  await capture(page, "settings-zh.png", async () => {
    await page.getByRole("button", { name: /设置|preferences/i }).first().click();
    await page.waitForTimeout(900);
  });
} finally {
  await app.close().catch(() => {});
}

if (problems.length) {
  console.error("\n✗ capture rejected:");
  for (const p of [...new Set(problems)]) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`\nWrote screenshots to ${OUT_DIR.replace(`${ROOT}/`, "")}`);
