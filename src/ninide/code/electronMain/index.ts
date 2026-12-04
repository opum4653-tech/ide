/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import "./logBootstrap";
import { refreshDefaultLogFile } from "./logBootstrap";
import { flushFlightRecorderSync } from "./diagnostics/flightRecorder";
import { bindIncidentRendererEmitter } from "./diagnostics/incidentWriter";
import { sanitizeRuntimeStateOnBoot } from "./diagnostics/runtimeRecovery";
import { EventEmitter } from "node:events";

EventEmitter.defaultMaxListeners = 64;
process.setMaxListeners(64);

import { app, BrowserWindow, Menu, shell } from "electron";

// Prevent Chromium Windows AppContainer/sandbox STATUS_BREAKPOINT (-2147483645)
// crashes on unsigned per-user Windows 10/11 installs and AMD/Intel GPU drivers.
if (process.platform === "win32") {
  app.commandLine.appendSwitch("no-sandbox");
  app.commandLine.appendSwitch("disable-gpu-sandbox");
}
import { createMainLogger } from "@ninide/logging-main";
import { generateTraceId } from "@ninide/logging-shared";

import { existsSync, mkdirSync } from "node:fs";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { installDragRegion } from "./window/window";
import { applyDataDirOverride, captureDefaultUserDataPath } from "./dataDir";
import { dispatchHarnessRpc, registerIpc, bindAgentHost, bindRendererEventEmitterFn } from "./ipc/index";
import { setActiveHarnessServer } from "./harness/harnessServer";
import type { HarnessServer } from "./harness/harnessServer";
import { createBridgeStatusBroadcaster, notifyBridgeUnavailable } from "./collaboration/sendSafe";
import { bootHarnessServer } from "./bootstrap/bootHarnessServer";
import { installAppLifecycle } from "./bootstrap/appLifecycle";
import { bootHostCore } from "./hostBoot";
import { attachHostCoreAgent } from "./hostAgent";
import { attachHostCorePermissions } from "./host/bridges/agentPermissionBridge";
import { attachHostCoreModelRouter } from "./host/bridges/agentModelRoutingBridge";
import { attachHostCoreSecretStore } from "./host/bridges/agentSecretStoreBridge";
import { attachHostCoreSessionSearch } from "./host/bridges/agentSessionSearchBridge";
import { attachHostCoreWorkspace } from "./host/bridges/agentWorkspaceBridge";
import { attachHostCoreAudit } from "./host/bridges/agentAuditBridge";
import { getCrashpadDir, installMainCrashHandlers, startCrashpad } from "./runtime/crashpad";
import { casdoorAuth } from "./casdoor/casdoorAuth";
import { initCasdoorSecurity, type CasdoorSecurityController } from "./security/casdoor";
import { perfTraceMark } from "./observability/perfTrace";
import { createMainWindow as buildMainWindow } from "./window/mainWindow";
import { installAppMenu } from "./window/appMenu";
import { installAutoUpdater, type AutoUpdaterHandle } from "./window/autoUpdater";
import { agentHome, pinPiAgentDirEnv, isPiAgentDirPinnedByUs } from "@ninide/storage";

let agentHost!: typeof import("./host/core/agentHost").agentHost;

const mainFilename = fileURLToPath(import.meta.url);
const mainDirname = dirname(mainFilename);
const execFileAsync = promisify(execFile);

app.setName("NinIDE");

pinPiAgentDirEnv();

let mainLogger: ReturnType<typeof createMainLogger> | null = null;
function ensureMainLogger(): ReturnType<typeof createMainLogger> {
  if (mainLogger) return mainLogger;
  let filePath = "";
  try {
    if (app.isReady()) {
      const logsDir = app.getPath("logs");
      if (!existsSync(logsDir)) mkdirSync(logsDir, { recursive: true });
      filePath = logsDir + "/ninide.log";
    }
  } catch {
    filePath = "";
  }
  const traceId = generateTraceId();
  mainLogger = createMainLogger({
    filePath,
    serviceName: "ninide-main",
    baseContext: { scope: "main", traceId },
  });

  mainLogger.info(
    {
      msg: "main.started",
      traceId,
      electronVersion: process.versions.electron ?? null,
      logsDir: filePath ? filePath.slice(0, filePath.lastIndexOf("/")) : null,

      agentHome: agentHome(),
      piAgentDirPinnedByUs: isPiAgentDirPinnedByUs(),
    },
    "ninide main started",
  );
  return mainLogger;
}

captureDefaultUserDataPath();
const developmentUserData = process.env.NINIDE_DEV_USER_DATA?.trim();
if (developmentUserData || process.env.NODE_ENV_ELECTRON_VITE === "development") {
  app.setPath("userData", developmentUserData || join(app.getPath("appData"), "NinIDE-dev"));
} else {
  applyDataDirOverride();
}

if (process.env.PI_NINIDE_DATA_DIR) {
  app.setPath("userData", process.env.PI_NINIDE_DATA_DIR);
}

refreshDefaultLogFile();

const bootRecovery = sanitizeRuntimeStateOnBoot(app.getPath("userData"), agentHome());
if (bootRecovery.eventsCompacted || bootRecovery.walsCheckpointed > 0) {
  console.info("[ninide-recovery] sanitized startup state:", bootRecovery);
}

startCrashpad({ dataDir: app.getPath("userData") });
const MAIN_CRASH_DUMP_DIR = getCrashpadDir() ?? join(app.getPath("userData"), "crash-dumps");

import { installAppTray, type AppTrayHandle } from "./window/tray";

if (process.platform === "win32") {
  app.setAppUserModelId("com.ninide.desktop");
}

installMainCrashHandlers({ crashpadDir: MAIN_CRASH_DUMP_DIR });

const SINGLE_INSTANCE_TAG = "ninide-desktop";
const gotSingleInstanceLock = app.requestSingleInstanceLock({
  additionalData: [SINGLE_INSTANCE_TAG],
});
if (!gotSingleInstanceLock) {

  app.quit();
  process.exit(0);
}
app.on("second-instance", () => {
   
  const all = BrowserWindow.getAllWindows();
  if (all.length > 0) {
    const win = all[0];
    if (win.isMinimized()) win.restore();
    win.focus();
  } else {
     
  }
});

const rendererIndex = join(mainDirname, "../../dist/renderer/workbench.html");
const preloadCandidates = [
  join(mainDirname, "../preload/index.cjs"),
  join(mainDirname, "../preload/index.js"),
];
const preloadPath = preloadCandidates.find((path) => existsSync(path)) ?? preloadCandidates[0];

let mainWindow: BrowserWindow | null = null;
let harnessServer: HarnessServer | null = null;
let autoUpdaterHandle: AutoUpdaterHandle | null = null;
let appTrayHandle: AppTrayHandle | null = null;

let casdoorController: CasdoorSecurityController | null = null;

casdoorController = initCasdoorSecurity({
  getMainWindow: () => mainWindow,
  syncWorkbenchScope: async (force) => {
    if (!agentHost) return;
    await agentHost.syncWorkbenchScope(force);
  },
  bindCurrentSessionToTenant: () => {
    if (!agentHost) return;
    (agentHost as any).bindCurrentSessionToTenant();
  },
});

async function ensureRendererBuild(): Promise<boolean> {
  if (existsSync(rendererIndex) || app.isPackaged || process.env.ELECTRON_SKIP_AUTO_BUILD === "1") {
    return existsSync(rendererIndex);
  }

  const projectRoot = join(mainDirname, "../..");
  const electronViteCli = join(projectRoot, "node_modules", "electron-vite", "bin", "electron-vite.js");
  if (!existsSync(electronViteCli)) {
    console.error(`[ninide-pi] renderer build missing and electron-vite was not found: ${electronViteCli}`);
    return false;
  }

  console.warn(`[ninide-pi] renderer build missing; building before startup: ${rendererIndex}`);
  try {
    await execFileAsync("node", [electronViteCli, "build"], {
      cwd: projectRoot,
      env: process.env,
      timeout: 180_000,
      maxBuffer: 8 * 1024 * 1024,
    });
  } catch (error) {
    console.error("[ninide-pi] automatic renderer build failed:", error);
    return false;
  }
  return existsSync(rendererIndex);
}

function createMainWindow(): BrowserWindow {
  const win = buildMainWindow({
    preloadPath,
    rendererIndex,
    perfTraceMark,
    notifyBridgeUnavailable,
  });
  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null;
  });
  mainWindow = win;
  return win;
}

installAppLifecycle({
  createMainWindow,
  installAppMenu: () => installAppMenu({ getMainWindow: () => mainWindow }),
  registerIpc: () => registerIpc(() => mainWindow),
  onSecondInstance: (commandLine) => {
    for (const argument of commandLine) casdoorController!.handleCasdoorProtocol(argument);
  },
  bridgeBroadcaster: createBridgeStatusBroadcaster(),
  onWindowCreated: () => {

    ensureMainLogger();
    bindIncidentRendererEmitter((incident) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        try {
          mainWindow.webContents.send("diagnostics://incident", incident);
        } catch {
          // ignore window teardown send
        }
      }
    });

    casdoorController!.setStatusListener();

    if (app.isPackaged) {
      autoUpdaterHandle = installAutoUpdater();
      void autoUpdaterHandle.trigger();
    }
    if (!appTrayHandle) {
      appTrayHandle = installAppTray({
        mainDirname,
        getMainWindow: () => mainWindow,
        onCheckForUpdates: autoUpdaterHandle ? () => void autoUpdaterHandle?.trigger() : undefined,
      });
    }
  },
  bootBackgroundServices,
  onBeforeQuit: () => {
    const server = harnessServer;
    harnessServer = null;
    if (server) {
      setActiveHarnessServer(undefined);
      void server.close().catch((error) => console.error("[ninide-harness] server close failed:", error));
    }
    autoUpdaterHandle?.stop();
    autoUpdaterHandle = null;
    appTrayHandle?.destroy();
    appTrayHandle = null;
    flushFlightRecorderSync();
  },
});

async function bootBackgroundServices(): Promise<void> {
  perfTraceMark("background-services-spawn");

  if (!agentHost) {
    const mod = await import("./host/core/agentHost");
    agentHost = mod.agentHost;
    bindAgentHost(agentHost);
    bindRendererEventEmitterFn(mod.bindRendererEventEmitter);
  }

  perfTraceMark("renderer-build-fastpath", { exists: existsSync(rendererIndex), packaged: app.isPackaged });
  void ensureRendererBuild().catch((error) => {
    console.error("[ninide-pi] automatic renderer build failed:", error);
  });

  perfTraceMark("casdoor-init-start");
  try {
    await casdoorAuth.init();
  } catch (error) {
    console.error("[ninide-pi] casdoor init failed:", error);
  }
  perfTraceMark("casdoor-init-end");
  casdoorController!.setLastScope(casdoorController!.casdoorScope());
  casdoorController!.markInitialized();
   
  for (const argument of process.argv) casdoorController!.handleCasdoorProtocol(argument);

  harnessServer = await bootHarnessServer({
    agent: agentHost,
    dispatchRpc: dispatchHarnessRpc as any,
  });

  try {
    await agentHost.init();
  } catch (err) {
    console.error("[ninide-pi] agent host init failed:", err);
  }

  try {
    const { host, handshake } = await bootHostCore({
      onSlowHint: () => console.warn("[ninide-boot] host-core boot > 30s"),
      onStalled: () => console.error("[ninide-boot] host-core boot > 180s; please restart"),
    });
    perfTraceMark("host-core-ready", { capabilities: handshake.capabilities.length });

    attachHostCorePermissions(host.inner);
    attachHostCoreModelRouter(host.inner);

    attachHostCoreSecretStore(host.inner);

    attachHostCoreSessionSearch(host.inner);

    attachHostCoreWorkspace(host.inner);

    attachHostCoreAudit(host.inner);
    attachHostCoreAgent(host);
  } catch (err) {
    console.error("[ninide-boot] host-core boot failed:", err);
  }
}
