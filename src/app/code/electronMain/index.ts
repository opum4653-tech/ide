/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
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

import { app, BrowserWindow, dialog, Menu, safeStorage, shell } from "electron";
import { registerRendererProtocol, registerRendererScheme, rendererUrl } from "./window/rendererProtocol";
import { installMainPlatformHandlers } from "./agent/workerBridge";
import { getAgentWorkerClient, shouldUseAgentWorkerProcess } from "./agent/workerClient";
import { createWorkerAgentHostProxy } from "./agent/workerAgentProxy";

// Prevent Chromium Windows AppContainer/sandbox STATUS_BREAKPOINT (-2147483645)
// crashes on unsigned per-user Windows 10/11 installs and AMD/Intel GPU drivers.
registerRendererScheme();

if (process.platform === "win32") {
  app.commandLine.appendSwitch("no-sandbox");
  app.commandLine.appendSwitch("disable-gpu-sandbox");
  app.commandLine.appendSwitch("disable-direct-composition-video-overlays");
}
import { createMainLogger } from "@app/loggingMain";
import { generateTraceId } from "@app/loggingShared";
import { product } from "@app/product";

import { existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { applyDataDirOverride, captureDefaultUserDataPath } from "./dataDir";
import { dispatchHarnessRpc, registerIpc, bindAgentHost, bindRendererEventEmitterFn } from "./ipc/index";
import { setActiveHarnessServer } from "./localServer/agentServer";
import type { HarnessServer } from "./localServer/agentServer";
import { createBridgeStatusBroadcaster, notifyBridgeUnavailable } from "./collaboration/sendSafe";
import { bootHarnessServer, cleanupHarnessDiscoveryFile } from "./bootstrap/bootLocalServer";
import { installAppLifecycle } from "./bootstrap/appLifecycle";
import { getCrashpadDir, startCrashpad } from "./diagnostics/crashpad";
import { installProcessGuards } from "./bootstrap/processGuards";
import { casdoorAuth } from "./authentication/casdoorAuth";
import { initCasdoorSecurity, type CasdoorSecurityController } from "./authentication/casdoorSecurity";
import { perfTraceMark } from "./diagnostics/perfTrace";
import { createMainWindow as buildMainWindow } from "./window/mainWindow";
import { setComputerUseOverlayBootConfig } from "./window/computerUse";
import { dispatchComputerUseHostAction } from "./window/computerUse";
import { installAppMenu } from "./window/appMenu";
import { installAutoUpdater, type AutoUpdaterHandle } from "./window/autoUpdater";
import { agentHome, pinNinsorAgentDirEnv, isNinsorAgentDirPinnedByUs } from "@app/storage";
import { slotManager } from "./agent/slotManager";

let agentHost: typeof import("../../platform/agent/node/agent/agentHost").agentHost | null = null;

const mainFilename = fileURLToPath(import.meta.url);
const mainDirname = dirname(mainFilename);

app.setName(product.nameShort);

pinNinsorAgentDirEnv();

let mainLogger: ReturnType<typeof createMainLogger> | null = null;
function ensureMainLogger(): ReturnType<typeof createMainLogger> {
  if (mainLogger) return mainLogger;
  let filePath = "";
  try {
    if (app.isReady()) {
      const logsDir = app.getPath("logs");
      if (!existsSync(logsDir)) mkdirSync(logsDir, { recursive: true });
      filePath = logsDir + "/app.log";
    }
  } catch {
    filePath = "";
  }
  const traceId = generateTraceId();
  mainLogger = createMainLogger({
    filePath,
    serviceName: "app-main",
    baseContext: { scope: "main", traceId },
  });

  mainLogger.info(
    {
      msg: "main.started",
      traceId,
      electronVersion: process.versions.electron ?? null,
      logsDir: filePath ? filePath.slice(0, filePath.lastIndexOf("/")) : null,

      agentHome: agentHome(),
      ninsorAgentAgentDirPinnedByUs: isNinsorAgentDirPinnedByUs(),
    },
    "app main started",
  );
  return mainLogger;
}

captureDefaultUserDataPath();
const developmentUserData = process.env.APP_DEV_USER_DATA?.trim();
if (developmentUserData || process.env.NODE_ENV_ELECTRON_VITE === "development") {
  app.setPath("userData", developmentUserData || join(app.getPath("appData"), `${product.nameShort}-dev`));
} else {
  applyDataDirOverride();
}

if (process.env.PI_APP_DATA_DIR) {
  app.setPath("userData", process.env.PI_APP_DATA_DIR);
}

if (process.env.APP_LOGS_DIR) {
  app.setAppLogsPath(process.env.APP_LOGS_DIR);
} else if (process.env.PI_APP_DATA_DIR || developmentUserData || !app.isPackaged) {
  app.setAppLogsPath(join(app.getPath("userData"), "logs"));
}

refreshDefaultLogFile();

installMainPlatformHandlers({
  getUserDataDir: () => app.getPath("userData"),
  getLogsDir: () => process.env.APP_LOGS_DIR?.trim() || app.getPath("logs"),
  openExternal: (url) => shell.openExternal(url),
  relaunch: () => app.relaunch(),
  exit: (code = 0) => app.exit(code),
  onBeforeQuit: (listener) => {
    app.on("before-quit", listener as never);
  },
  onceBeforeQuit: (listener) => {
    app.once("before-quit", listener as never);
  },
  getMainWindow: () => BrowserWindow.getAllWindows()[0] ?? null,
  getAllWindows: () => BrowserWindow.getAllWindows(),
  showMessageBox: (winOrOptions, options) =>
    options === undefined
      ? dialog.showMessageBox(winOrOptions as never)
      : dialog.showMessageBox(winOrOptions as BrowserWindow, options as never),
  setAsDefaultProtocolClient: (protocol, execPath, args) =>
    execPath
      ? app.setAsDefaultProtocolClient(protocol, execPath, args)
      : app.setAsDefaultProtocolClient(protocol),
  trashItem: async (targetPath) => {
    await shell.trashItem(targetPath);
  },
  safeStorage: {
    isEncryptionAvailable: () => safeStorage.isEncryptionAvailable(),
    encryptString: (text) => safeStorage.encryptString(text),
    decryptString: (buf) => safeStorage.decryptString(buf),
  },
  computerUseAction: (op, params) => dispatchComputerUseHostAction(op, params),
});

const bootRecovery = sanitizeRuntimeStateOnBoot(app.getPath("userData"), agentHome());
if (bootRecovery.eventsCompacted || bootRecovery.walsCheckpointed > 0) {
  console.info("[app-recovery] sanitized startup state:", bootRecovery);
}

startCrashpad({ dataDir: app.getPath("userData") });
const MAIN_CRASH_DUMP_DIR = getCrashpadDir() ?? join(app.getPath("userData"), "crash-dumps");

import { installAppTray, type AppTrayHandle } from "./window/tray";

if (process.platform === "win32") {
  app.setAppUserModelId(product.appId);
}

installProcessGuards({ crashpadDir: MAIN_CRASH_DUMP_DIR });

const SINGLE_INSTANCE_TAG = `${product.applicationName}-desktop`;
const gotSingleInstanceLock = app.requestSingleInstanceLock({
  additionalData: [SINGLE_INSTANCE_TAG],
});
if (!gotSingleInstanceLock) {

  app.quit();
  process.exit(0);
}

const appRootPath = app.getAppPath();
const rendererCandidates = [
  join(appRootPath, "dist/renderer/workbench.html"),
  join(mainDirname, "../../dist/renderer/workbench.html"),
  join(mainDirname, "../../../dist/renderer/workbench.html"),
  join(mainDirname, "../renderer/workbench.html"),
  join(mainDirname, "../../renderer/workbench.html"),
];
const rendererIndex = rendererCandidates.find((path) => existsSync(path)) ?? rendererCandidates[0];
const preloadCandidates = [
  join(appRootPath, "dist/preload/index.cjs"),
  join(appRootPath, "dist/preload/index.js"),
  join(mainDirname, "../preload/index.cjs"),
  join(mainDirname, "../../preload/index.cjs"),
  join(mainDirname, "../preload/index.js"),
  join(mainDirname, "../../preload/index.js"),
];
const preloadPath = preloadCandidates.find((path) => existsSync(path)) ?? preloadCandidates[0];
setComputerUseOverlayBootConfig({ preloadPath, rendererIndex, rendererUrl: rendererUrl() });

let mainWindow: BrowserWindow | null = null;
let harnessServer: HarnessServer | null = null;
let autoUpdaterHandle: AutoUpdaterHandle | null = null;
let appTrayHandle: AppTrayHandle | null = null;

let casdoorController: CasdoorSecurityController | null = null;

casdoorController = initCasdoorSecurity({
  getMainWindow: () => mainWindow,
  syncWorkbenchScope: async (force) => {
    await slotManager.syncWorkspaceScopeIfSupported(force);
  },
  bindCurrentSessionToTenant: () => {
    void slotManager.bindTenantIfSupported();
  },
});

let rendererProtocolReady = false;
function createMainWindow(): BrowserWindow {
  if (!rendererProtocolReady && existsSync(rendererIndex)) {
    registerRendererProtocol(rendererIndex);
    rendererProtocolReady = true;
  }
  const win = buildMainWindow({
    preloadPath,
    rendererIndex,
    rendererUrl: rendererUrl(),
    perfTraceMark,
    notifyBridgeUnavailable,
  });
  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null;
  });
  mainWindow = win;
  return win;
}

const IS_HEADLESS = process.argv.includes("--headless") || process.env.APP_HEADLESS === "1";

function ensureAutoUpdater(): AutoUpdaterHandle {
  if (!autoUpdaterHandle) {
    autoUpdaterHandle = installAutoUpdater();
  }
  return autoUpdaterHandle;
}

installAppLifecycle({
  headless: IS_HEADLESS,
  createMainWindow,
  installAppMenu: () =>
    installAppMenu({
      getMainWindow: () => mainWindow,
      onCheckForUpdates: () => void ensureAutoUpdater().trigger(),
    }),
  registerIpc: async () => {
    ensureAutoUpdater();
    await registerIpc(() => mainWindow);
  },
  isBackgroundDraining: () => slotManager.isBusy(),
  onSecondInstance: (commandLine) => {
    for (const argument of commandLine) casdoorController!.handleCasdoorProtocol(argument);
    if (!commandLine.includes("--headless") && !mainWindow) {
      createMainWindow();
    }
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

    const updater = ensureAutoUpdater();
    if (!appTrayHandle) {
      appTrayHandle = installAppTray({
        mainDirname,
        getMainWindow: () => mainWindow,
        onCheckForUpdates: () => void updater.trigger(),
      });
    }
  },
  bootBackgroundServices,
  onBeforeQuit: () => {
    cleanupHarnessDiscoveryFile();
    const server = harnessServer;
    harnessServer = null;
    if (server) {
      setActiveHarnessServer(undefined);
      void server.close().catch((error) => console.error("[app-harness] server close failed:", error));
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

  const agentDisabled = process.env.APP_AGENT_DISABLED === "1" || process.env.APP_STANDALONE === "1";

  if (!agentDisabled && !agentHost) {
    if (shouldUseAgentWorkerProcess()) {
      const workerClient = getAgentWorkerClient();
      const workerProxy = createWorkerAgentHostProxy(workerClient);
      agentHost = workerProxy as unknown as typeof import("../../platform/agent/node/agent/agentHost").agentHost;
      bindAgentHost(agentHost);
      bindRendererEventEmitterFn(((cb: (channel: string, payload: unknown) => void) =>
        workerClient.setRendererEmitter(cb)) as unknown as typeof import("../../platform/agent/node/agent/agentHost").bindRendererEventEmitter);
      void workerClient.ensureStarted().catch((err) => {
        console.error("[app] failed to start agent worker process:", err);
      });
    } else {
      const { installAgentHostAdapter } = await import("./agent/agentHostAdapter");
      installAgentHostAdapter();
      const mod = await import("../../platform/agent/node/agent/agentHost");
      agentHost = mod.agentHost;
      bindAgentHost(agentHost);
      bindRendererEventEmitterFn(mod.bindRendererEventEmitter);
      const { installQuitGate, quitGateState } = await import("./agent/quitGate");
      quitGateState.quitGateInstalled = true;
      installQuitGate({
        listActiveTasks: () => [...mod.state.runningTasks.values()] as never,
        killTask: async (taskId) => { await agentHost!.killTask(taskId); },
        dispose: () => agentHost!.dispose(),
      });
    }
  }

  const slotSnapshot = await slotManager.bootDefault({ agentDisabled });
  void slotSnapshot;

  perfTraceMark("renderer-build-fastpath", { exists: existsSync(rendererIndex), packaged: app.isPackaged });

  perfTraceMark("casdoor-init-start");
  try {
    await casdoorAuth.init();
  } catch (error) {
    console.error("[app-pi] casdoor init failed:", error);
  }
  perfTraceMark("casdoor-init-end");
  casdoorController!.setLastScope(casdoorController!.casdoorScope());
  casdoorController!.markInitialized();
   
  for (const argument of process.argv) casdoorController!.handleCasdoorProtocol(argument);

  if (!agentDisabled && agentHost && slotManager.hasBuiltinActive()) {
    harnessServer = await bootHarnessServer({
      agent: agentHost,
      dispatchRpc: dispatchHarnessRpc as any,
    });
  }

  try {
    await slotManager.initActive();
  } catch (err) {
    console.error("[app-pi] agent slot init failed:", err);
  }

}
