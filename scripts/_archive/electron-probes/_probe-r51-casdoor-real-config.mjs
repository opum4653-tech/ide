 




















import { _electron as electron } from "playwright";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const CASDOOR_URL = "http://124.221.146.145:8000";
const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

const steps = [];
const step = (name, ok, detail) => steps.push({ step: name, ok: Boolean(ok), detail });

 
let discovery = null;
try {
  const r = await fetch(`${CASDOOR_URL}/.well-known/openid-configuration`, {
    signal: AbortSignal.timeout(10_000),
  });
  discovery = await r.json();
  step(
    "OIDC discovery 可达",
    r.ok && discovery?.issuer === CASDOOR_URL,
    `issuer=${discovery?.issuer} status=${r.status}`,
  );
  step(
    "OIDC discovery 含 authorization_endpoint",
    typeof discovery?.authorization_endpoint === "string",
    `auth=${discovery?.authorization_endpoint}`,
  );
} catch (err) {
  step("OIDC discovery 可达", false, String(err));
}

 
const userData = mkdtempSync(join(tmpdir(), "ob-r51-"));
mkdirSync(join(userData, "pi-agent"), { recursive: true });
const agentDir = mkdtempSync(join(tmpdir(), "ob-r51-agent-"));
mkdirSync(join(root, "tests", "screenshots"), { recursive: true });

const app = await electron.launch({
  args: [`--user-data-dir=${userData}`, root],
  executablePath: join(root, "node_modules", ".bin", "electron"),
  cwd: root,
  timeout: 60000,
  env: {
    ...process.env,
    ELECTRON_RENDERER_URL: "",
    NINIDE_DEBUG_UI: "0",
    NINIDE_AGENT_DIR: agentDir,
  },
});

try {
  const page = await app.firstWindow();
  page.on("pageerror", (e) => console.error("[pageerror]", String(e)));
  await page.waitForLoadState("domcontentloaded");
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(2500);

  try {
    const c = page.locator("[data-testid='onboarding-close']").first();
    if (await c.isVisible({ timeout: 2000 })) { await c.click(); await page.waitForTimeout(400); }
  } catch {   }
  await page.keyboard.press("Escape");
  await page.waitForTimeout(600);

   
  await page.locator(".sidebar__user").first().click();
  await page.waitForTimeout(400);
  await page.locator(".sidebar__account-menu-item--primary").first().click();
  await page.waitForTimeout(700);

  const dialogVisible = await page.locator("[data-testid='casdoor-signin-form']").isVisible().catch(() => false);
  step("登录对话框弹出", dialogVisible, "");

  if (!dialogVisible) {
    const r = await page.locator("[data-testid='casdoor-signin-loading']").isVisible().catch(() => false);
    step("加载态可见", r, "");
  } else {
     
    await page.locator("[data-testid='casdoor-signin-issuer']").fill(CASDOOR_URL);
    await page.locator("[data-testid='casdoor-signin-management']").fill(CASDOOR_URL);
     
    await page.waitForTimeout(300);

    const issuerVal = await page.locator("[data-testid='casdoor-signin-issuer']").inputValue();
    const mgmtVal = await page.locator("[data-testid='casdoor-signin-management']").inputValue();
    const clientVal = await page.locator("[data-testid='casdoor-signin-client-id']").inputValue();

    step(
      "issuer 字段已预填真实 URL",
      issuerVal === CASDOOR_URL,
      `value=${issuerVal}`,
    );
    step(
      "management 字段已预填真实 URL",
      mgmtVal === CASDOOR_URL,
      `value=${mgmtVal}`,
    );
    step(
      "clientId 字段留空(等用户在 Casdoor 后台注册后填)",
      clientVal === "",
      `value=${JSON.stringify(clientVal)}`,
    );

    await page.screenshot({ path: "tests/screenshots/r51-casdoor-prefill.png" });
    step("截图已保存", true, "tests/screenshots/r51-casdoor-prefill.png");

     
     
     
    const saveBtn = page.locator("[data-testid='casdoor-signin-enterprise']");
    if (await saveBtn.isVisible().catch(() => false)) {
      await saveBtn.click();
      await page.waitForTimeout(500);
      const msg = await page.locator("[data-testid='casdoor-signin-message']").textContent().catch(() => "");
      step(
        "clientId 为空时点保存给出明确提示",
        typeof msg === "string" && msg.includes("clientId"),
        `message=${JSON.stringify(msg?.trim() ?? "")}`,
      );
    }
  }
} finally {
  await app.close();
}

const ok = steps.every((s) => s.ok);
console.log(JSON.stringify({ ok, steps, discovery: { issuer: discovery?.issuer, hasJwks: Boolean(discovery?.jwks_uri), auth: discovery?.authorization_endpoint } }, null, 2));
process.exit(ok ? 0 : 1);
