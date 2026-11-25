 










































import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

 
export const REPO_ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

 
export const DOTENV_LOCAL_PATH = join(REPO_ROOT, ".env.e2e.local");

 








export function credentialStoreCandidates(env = process.env, home = homedir()) {
  const agentHome =
    env.NINIDE_AGENT_DIR ?? env.PI_CODING_AGENT_DIR ?? join(env.PI_HOME ?? home, ".ninide", "agent");
   
   
  return [...new Set([
    join(agentHome, "auth.json"),
    join(home, ".ninide", "agent", "auth.json"),
    join(home, ".pi", "agent", "auth.json"),
  ])];
}

 









export const DEFAULT_BASE_URL = "https://api.minimaxi.com/anthropic";
export const DEFAULT_MODEL_ID = "MiniMax-M3";
export const DEFAULT_PROVIDER = "minimax";

 








export const PROVIDER_ALIASES = {
  minimax: ["minimax", "minimax-cn"],
  "minimax-cn": ["minimax-cn", "minimax"],
};

 












export const PROVIDER_CREDENTIAL_ENV_VARS = Object.freeze([
   
  "ANTHROPIC_AUTH_TOKEN",
  "ANTHROPIC_OAUTH_TOKEN",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_BASE_URL",
   
  "OPENAI_API_KEY",
  "OPENAI_BASE_URL",
  "AZURE_OPENAI_API_KEY",
  "GEMINI_API_KEY",
  "GOOGLE_CLOUD_API_KEY",
  "GOOGLE_APPLICATION_CREDENTIALS",
  "DEEPSEEK_API_KEY",
  "GROQ_API_KEY",
  "CEREBRAS_API_KEY",
  "XAI_API_KEY",
  "MISTRAL_API_KEY",
  "MINIMAX_API_KEY",
  "MINIMAX_CN_API_KEY",
  "MOONSHOT_API_KEY",
  "KIMI_API_KEY",
  "ZAI_API_KEY",
  "OPENROUTER_API_KEY",
  "TOGETHER_API_KEY",
  "FIREWORKS_API_KEY",
  "BASETEN_API_KEY",
  "NVIDIA_API_KEY",
  "HF_TOKEN",
  "COPILOT_GITHUB_TOKEN",
  "OPENCODE_API_KEY",
  "AI_GATEWAY_API_KEY",
  "CLOUDFLARE_API_KEY",
  "XIAOMI_API_KEY",
   
  "AWS_PROFILE",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_BEARER_TOKEN_BEDROCK",
]);

 





export function scrubProviderCredentials(env) {
  const scrubbed = new Set(PROVIDER_CREDENTIAL_ENV_VARS);
  const result = {};
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) continue;
    if (scrubbed.has(key)) continue;
    result[key] = String(value);
  }
  return result;
}

 





export function parseDotEnv(text) {
  const out = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

 
export function readDotEnvLocal(path = DOTENV_LOCAL_PATH) {
  if (!existsSync(path)) return {};
  try {
    return parseDotEnv(readFileSync(path, "utf8"));
  } catch {
    return {};
  }
}

 






export function readStoredApiKey(providerId = DEFAULT_PROVIDER, env = process.env) {
  const ids = PROVIDER_ALIASES[providerId] ?? [providerId];
  for (const authPath of credentialStoreCandidates(env)) {
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(authPath, "utf8"));
    } catch {
      continue;  
    }
    for (const id of ids) {
      const entry = parsed?.[id];
      if (!entry) continue;
      const key = typeof entry === "string" ? entry : (entry.key ?? entry.apiKey);
      if (typeof key === "string" && key.length > 0) return { key, source: displayPath(authPath, env) };
    }
  }
  return undefined;
}

 
function displayPath(file, env = process.env) {
  const home = env.HOME ?? homedir();
  return file.startsWith(`${home}/`) ? `~${file.slice(home.length)}` : file;
}

 



export function readPiApiKey(providerId = DEFAULT_PROVIDER) {
  return readStoredApiKey(providerId)?.key;
}

 







export function resolveE2ECredentials({ provider = DEFAULT_PROVIDER, env = process.env } = {}) {
  const local = readDotEnvLocal();

  const pick = (name) => {
    const fromEnv = env[name]?.trim();
    if (fromEnv) return { value: fromEnv, source: "env" };
    const fromLocal = local[name]?.trim();
    if (fromLocal) return { value: fromLocal, source: ".env.e2e.local" };
    return undefined;
  };

  const key = pick("NINIDE_E2E_API_KEY");
  const base = pick("NINIDE_E2E_BASE_URL");
  const model = pick("NINIDE_E2E_MODEL_ID");

  let apiKey = key?.value;
  let source = key?.source;
  if (!apiKey) {
    const stored = readStoredApiKey(provider, env);
    apiKey = stored?.key;
    if (stored) source = stored.source;
  }

  return {
    apiKey,
    baseUrl: base?.value ?? DEFAULT_BASE_URL,
    modelId: model?.value ?? DEFAULT_MODEL_ID,
    provider,
    source: apiKey ? source : "none",
  };
}

 
export function describeSource(creds) {
  const stores = credentialStoreCandidates().map((file) => displayPath(file)).join(", ");
  if (!creds.apiKey) return `no credentials found (env, .env.e2e.local, ${stores})`;
  return `provider=${creds.provider} model=${creds.modelId} baseUrl=${creds.baseUrl} key=<${creds.apiKey.length} chars from ${creds.source}>`;
}

 







export function hydrateE2EEnv({ provider = DEFAULT_PROVIDER, env = process.env } = {}) {
  const creds = resolveE2ECredentials({ provider, env });
  if (creds.apiKey) {
    env.NINIDE_E2E_API_KEY ??= creds.apiKey;
    env.NINIDE_E2E_BASE_URL ??= creds.baseUrl;
    env.NINIDE_E2E_MODEL_ID ??= creds.modelId;
  }
  return creds;
}
