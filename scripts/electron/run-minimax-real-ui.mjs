 











































import { spawn } from "node:child_process";
import { join } from "node:path";
import {
  DEFAULT_BASE_URL,
  DEFAULT_MODEL_ID,
  DEFAULT_PROVIDER,
  REPO_ROOT as ROOT,
  describeSource,
  resolveE2ECredentials,
  scrubProviderCredentials,
} from "../lib/e2e-credentials.mjs";

const SMOKE = join(ROOT, "scripts", "electron", "real-ui-smoke.mjs");

function parseArgs(argv) {
  const out = { baseUrl: DEFAULT_BASE_URL, modelId: DEFAULT_MODEL_ID, provider: DEFAULT_PROVIDER };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      const value = argv[i + 1];
      if (value === undefined) throw new Error(`${arg} requires a value`);
      i += 1;
      return value;
    };
    if (arg === "--base-url") out.baseUrl = next();
    else if (arg === "--model") out.modelId = next();
    else if (arg === "--provider") out.provider = next();
    else throw new Error(`unknown argument: ${arg}`);
  }
  return out;
}

function buildChildEnv(apiKey, { baseUrl, modelId }) {
  const env = scrubProviderCredentials(process.env);
  env.NINIDE_E2E_REQUIRED = "1";
  env.NINIDE_E2E_API_KEY = apiKey;
  env.NINIDE_E2E_BASE_URL = baseUrl;
  env.NINIDE_E2E_MODEL_ID = modelId;
  return env;
}

const options = parseArgs(process.argv.slice(2));

 





const credentials = resolveE2ECredentials({ provider: options.provider });
if (!credentials.apiKey) {
  console.error(`[minimax-real-ui] ${describeSource(credentials)}`);
  console.error(
    "[minimax-real-ui] set NINIDE_E2E_API_KEY, add it to .env.e2e.local, or run `pi auth login minimax`.",
  );
  process.exit(1);
}

 
if (options.baseUrl === DEFAULT_BASE_URL) options.baseUrl = credentials.baseUrl;
if (options.modelId === DEFAULT_MODEL_ID) options.modelId = credentials.modelId;

console.log(`[minimax-real-ui] ${describeSource({ ...credentials, ...options })}`);

const child = spawn(process.execPath, [SMOKE], {
  cwd: ROOT,
  env: buildChildEnv(credentials.apiKey, options),
  stdio: "inherit",
});

child.on("exit", (code, signal) => {
  if (signal) {
    console.error(`[minimax-real-ui] real-ui-smoke terminated by signal ${signal}`);
    process.exit(1);
  }
  process.exit(code ?? 1);
});
