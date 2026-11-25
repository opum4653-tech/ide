 










import { _electron as electron } from "playwright";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir, tmpdir } from "node:os";

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const homeDir = homedir();
const SHOT_DIR = "/tmp/ob-p0-verify";
mkdirSync(SHOT_DIR, { recursive: true });
const log = (msg) => console.log(`[p0] ${msg}`);

const userData = mkdtempSync(join(tmpdir(), "ob-p0-ud-"));
const piAgentDir = join(userData, "pi-agent");
mkdirSync(piAgentDir, { recursive: true });
writeFileSync(join(piAgentDir, "models.json"), `${JSON.stringify({ providers: {} }, null, 2)}\n`, { mode: 0o600 });
writeFileSync(join(piAgentDir, "auth.json"), `${JSON.stringify({}, null, 2)}\n`, { mode: 0o600 });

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
const consoleErrors = [];

try {
  log("launching Electron against dist…");
  app = await electron.launch({
    args: [`--user-data-dir=${userData}`, ROOT],
    executablePath: process.env.NINIDE_ELECTRON_PATH ?? join(ROOT, "node_modules", ".bin", "electron"),
    cwd: ROOT,
    timeout: 90_000,
    env: childEnv,
  });
  page = await app.firstWindow();
  page.on("console", (m) => {
    if (m.type() === "error") {
      const text = String(m.text()).slice(0, 300);
      consoleErrors.push(text);
      log(`console.error: ${text}`);
    }
  });
  page.on("pageerror", (e) => {
    const text = String(e.message).slice(0, 300);
    consoleErrors.push(text);
    log(`pageerror: ${text}`);
  });
  page.on("console", (m) => {
    if (m.type() === "warning" && /CSP|Content Security Policy|Refused/i.test(m.text())) {
      log(`console.warn: ${String(m.text()).slice(0, 300)}`);
    }
  });
  await page.locator("#root").waitFor({ state: "attached", timeout: 60_000 });
  log("renderer attached");

   
  const apiOk = await page.waitForFunction(
    () => Boolean(window.api?.apiVersion === 1),
    undefined,
    { timeout: 30_000 },
  ).then(() => true).catch(() => false);
  record("S1", "sandbox:true 下 preload 桥可用(window.api)", apiOk);

   
  await page.locator(".workspace-picker__trigger").waitFor({ state: "visible", timeout: 30_000 });
  record("S4", "工作区 UI 真实渲染(composer 可见)", true);
  await page.click("[data-testid='onboarding-wizard'] [aria-label='关闭引导']", { timeout: 2500 }).catch(() => {});
  await page.waitForTimeout(1500);

   
  const st = await page.evaluate(
    ({ d }) => window.api.invoke("git:status", { cwd: d }),
    { d: ROOT },
  );
  record("S3", "IPC 往返(git:status)", st?.isRepo === true, `${st?.entries?.length ?? "?"} 条`);

   
  await page.evaluate(async () => {
    await window.api.invoke("agent:providers-save-provider", {
      provider: {
        id: "p0-probe",
        label: "p0-probe",
        providerKind: "custom_anthropic",
        apiKey: "sk-p0-probe-not-a-real-key",
        baseUrl: "https://example.invalid",
        apiBackend: "messages",
        authScheme: "x_api_key",
      },
    });
  }).catch(() => null);
  const { statSync } = await import("node:fs");
  const agentDir = join(piAgentDir);
  const authPath = join(agentDir, "auth.json");
  let authMode = 0;
  let dirMode = 0;
  let authExists = false;
  try {
    authMode = statSync(authPath).mode & 0o777;
    dirMode = statSync(agentDir).mode & 0o777;
    authExists = true;
  } catch {   }
  record(
    "P1",
    "P0.1 auth.json 0600 + 目录 0700(真实应用写路径)",
    authExists && authMode === 0o600 && dirMode === 0o700,
    `exists=${authExists} auth=${authMode.toString(8)} dir=${dirMode.toString(8)}`,
  );

   
   
   
  const { readdirSync } = await import("node:fs");
  let logFile = "";
  for (const dir of [join(userData, "logs"), join(homeDir, "Library", "Logs", "Electron"), join(homeDir, "Library", "Logs", "NinIDE")]) {
    try {
      const files = readdirSync(dir).filter((f) => f.endsWith(".log"));
      if (files.length > 0) {
        logFile = join(dir, files[0]);
        break;
      }
    } catch {   }
  }
  record("L1", "P0.7 主进程日志落盘", Boolean(logFile), logFile || "未找到 *.log");

   
   
  await page.evaluate(() => window.api.invoke("storage:metrics", undefined)).catch(() => null);
  const backup = await page
    .evaluate(() => window.api.invoke("storage:backup-create", undefined))
    .catch((error) => ({ error: String(error) }));
  const backupOk =
    typeof backup?.path === "string" &&
    backup.path.length > 0 &&
    (() => {
      try {
        return statSync(backup.path).size > 0;
      } catch {
        return false;
      }
    })();
  record("B1", "数据备份通道真机可用(VACUUM INTO 产物非空)", backupOk, String(backup?.path ?? backup?.error ?? "").slice(0, 120));

   
  const csp = await page.evaluate(() =>
    document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute("content") ?? "",
  );
  record("S2a", "CSP meta 存在", csp.includes("script-src"), csp.slice(0, 80));
  const cspViolations = consoleErrors.filter((e) =>
    /Refused to (load|execute|apply|connect|frame)|Content Security Policy|CSP/i.test(e),
  );
  const reactErrors = consoleErrors.filter((e) => /Minified React error|React error/i.test(e));
  const otherErrors = consoleErrors.filter(
    (e) => !cspViolations.includes(e) && !reactErrors.includes(e),
  );
  record("S2b", "零 CSP 违规", cspViolations.length === 0, cspViolations.slice(0, 3).join(" | "));
  record("S2c", "零 React 错误", reactErrors.length === 0, reactErrors.slice(0, 3).join(" | "));
  record("S2d", "零其他 console 错误", otherErrors.length === 0, otherErrors.slice(0, 3).join(" | "));

  await page.screenshot({ path: join(SHOT_DIR, "p0-launch.png") });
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
  } catch {}
}

const failed = checks.filter((c) => !c.ok);
console.log(`\n[p0] ${checks.length - failed.length}/${checks.length} checks passed. Screenshots: ${SHOT_DIR}`);
process.exit(failed.length > 0 ? 1 : 0);
