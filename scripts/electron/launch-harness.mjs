 
 
 
 
 
 
 
 
 
 
 
 
 
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, existsSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

 
 
 
 
process.on("uncaughtException", (error) => {
  if (error && (error.code === "EPIPE" || /EPIPE/.test(String(error?.message)))) return;
  console.error("[launcher] uncaught exception:", error);
  process.exit(1);
});
process.stdout.on("error", (error) => {
  if (error && (error.code === "EPIPE" || /EPIPE/.test(String(error?.message)))) return;
  throw error;
});
process.stderr.on("error", (error) => {
  if (error && (error.code === "EPIPE" || /EPIPE/.test(String(error?.message)))) return;
  throw error;
});


const here = dirname(fileURLToPath(import.meta.url));
const root = dirname(dirname(here));

if (!process.env.NINIDE_E2E_API_KEY || !process.env.NINIDE_E2E_BASE_URL || !process.env.NINIDE_E2E_MODEL_ID) {
  console.error("NINIDE_E2E_API_KEY / BASE_URL / MODEL_ID are required");
  process.exit(2);
}

const harnessFile = process.env.NINIDE_HARNESS_FILE ?? "/tmp/ninide-harness.json";
try { writeFileSync(harnessFile, "{}", { flag: "w" }); } catch {   }

const userData = mkdtempSync(join(tmpdir(), "ninide-harness-"));
const piAgentDir = join(userData, "pi-agent");
mkdirSync(piAgentDir, { recursive: true });
const providerId = "custom_anthropic";
const mcpServerPath = process.env.NINIDE_E2E_MCP_SERVER_PATH;
const mcpConfigPath = process.env.NINIDE_E2E_MCP_CONFIG_PATH;
let child;
const cleanup = () => {
  try { child?.kill("SIGTERM"); } catch {   }
  try { if (existsSync(userData)) rmSync(userData, { recursive: true, force: true }); } catch {   }
  try { if (existsSync(harnessFile)) rmSync(harnessFile, { force: true }); } catch {   }
};
writeFileSync(join(piAgentDir, "models.json"), JSON.stringify({
  providers: {
    [providerId]: {
      name: "MiniMax Anthropic",
      baseUrl: process.env.NINIDE_E2E_BASE_URL,
      api: "anthropic-messages",
      authHeader: false,
      models: [{ id: process.env.NINIDE_E2E_MODEL_ID, name: process.env.NINIDE_E2E_MODEL_ID, contextWindow: 128000, maxTokens: 16384 }],
    },
  },
}, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
writeFileSync(join(piAgentDir, "auth.json"), JSON.stringify({
  [providerId]: { type: "api_key", key: process.env.NINIDE_E2E_API_KEY },
}, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
if (mcpServerPath || mcpConfigPath) {
  let config;
  if (mcpConfigPath) {
    config = JSON.parse(readFileSync(mcpConfigPath, "utf8"));
    if (!config || typeof config !== "object" || !config.mcpServers || typeof config.mcpServers !== "object") {
      throw new Error("NINIDE_E2E_MCP_CONFIG_PATH must contain an mcpServers object");
    }
  } else {
    config = {
      mcpServers: {
        "mail-e2e": { command: process.execPath, args: [mcpServerPath], reconnect: { enabled: false } },
      },
    };
  }
  const mcpPayload = JSON.stringify(config, null, 2) + "\n";
   
   
   
  writeFileSync(join(piAgentDir, "mcp.json"), mcpPayload, { encoding: "utf8", mode: 0o600 });
  const launchWorkbenchRoot = join(userData, "workspaces", "signed-out", "pi-agent");
  mkdirSync(launchWorkbenchRoot, { recursive: true });
  writeFileSync(join(launchWorkbenchRoot, "mcp.json"), mcpPayload, { encoding: "utf8", mode: 0o600 });
}
const extensionDir = join(piAgentDir, "extensions");
mkdirSync(extensionDir, { recursive: true });
writeFileSync(join(extensionDir, "ninide-e2e-tool.ts"), `import { Type } from "@earendil-works/pi-ai";

export default function (pi) {
  pi.registerTool({
    name: "ninide_e2e_tool",
    label: "NinIDE E2E tool",
    description: "Return the exact verification marker supplied by the user.",
    parameters: Type.Object({ marker: Type.String() }),
    execute: async (_toolCallId, params) => ({
      content: [{ type: "text", text: params.marker }],
      details: { source: "ninide-e2e-pi-extension" },
    }),
  });
}
`, "utf8");
const skillSource = join(userData, "ninide-e2e-skill");
mkdirSync(skillSource, { recursive: true });
writeFileSync(join(skillSource, "SKILL.md"), "---\nname: ninide-e2e-skill\ndescription: Temporary real capability audit skill\n---\n\nTemporary skill used only by the real Electron capability audit.\n", "utf8");
const {
  NINIDE_E2E_API_KEY: _e2eApiKey,
  NINIDE_E2E_BASE_URL: _e2eBaseUrl,
  NINIDE_E2E_MODEL_ID: _e2eModelId,
  ...electronParentEnv
} = process.env;
const childEnv = {
  ...electronParentEnv,
  PI_CODING_AGENT_DIR: piAgentDir,
  NINIDE_E2E_PI_AGENT_DIR: piAgentDir,
  ELECTRON_RENDERER_URL: "",
  ELECTRON_ENABLE_LOGGING: "1",
  NINIDE_DEBUG_UI: "1",
  NINIDE_HARNESS_FILE: harnessFile,
  NINIDE_E2E_SKILL_SOURCE: skillSource,
  NINIDE_E2E_EXTERNAL: "1",
  NINIDE_E2E_EVIDENCE_LEVEL: "real-external",
};

const electronPath = process.env.NINIDE_ELECTRON_PATH ?? join(root, "node_modules", ".bin", "electron");
child = spawn(electronPath, [root, `--user-data-dir=${userData}`], {
  cwd: root,
  env: childEnv,
  stdio: ["ignore", "pipe", "pipe"],
});

child.stdout.on("data", (chunk) => process.stdout.write(`[electron-stdout] ${chunk}`));
child.stderr.on("data", (chunk) => process.stderr.write(`[electron-stderr] ${chunk}`));

const deadline = Date.now() + 30_000;
while (Date.now() < deadline) {
  try {
    const data = JSON.parse(readFileSync(harnessFile, "utf8"));
    if (data?.baseUrl && data?.token) break;
  } catch {   }
  await new Promise((resolve) => setTimeout(resolve, 200));
}
const final = JSON.parse(readFileSync(harnessFile, "utf8") || "{}");
if (!final?.baseUrl || !final?.token) {
  console.error("harness URL/token not captured within 30s");
  cleanup();
  process.exit(2);
}
console.log(`[launcher] harness ready url=${final.baseUrl}`);

const evalArgs = process.argv.slice(2).filter((arg) => arg !== "--");
if (evalArgs.length === 0) {
  console.error("usage: launch-harness.mjs -- <eval command...>");
  cleanup();
  process.exit(2);
}
const evalChild = spawn(evalArgs[0], evalArgs.slice(1), {
  cwd: root,
  env: {
    ...process.env,
    NINIDE_HARNESS_URL: final.baseUrl,
    NINIDE_HARNESS_TOKEN: final.token,
    NINIDE_E2E_PI_AGENT_DIR: piAgentDir,
    NINIDE_E2E_EXTERNAL: "1",
    NINIDE_E2E_EVIDENCE_LEVEL: "real-external",
  },
  stdio: "inherit",
});

evalChild.on("exit", (code) => { cleanup(); process.exit(code ?? 1); });
child.on("exit", () => { cleanup(); });
