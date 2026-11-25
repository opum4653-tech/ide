 




































import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { resolveE2ECredentials } from "../lib/e2e-credentials.mjs";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const dotEnvPath = join(root, ".env.e2e.local");

 









function parseDotEnv(text) {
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

const localEnv = existsSync(dotEnvPath) ? parseDotEnv(readFileSync(dotEnvPath, "utf8")) : {};
 
 
 
const apiKey = resolveE2ECredentials({ provider: "minimax" }).apiKey ?? localEnv.NINIDE_E2E_API_KEY;
const report = {
  schema: "ninide.minimax-probe.v1",
  generatedAt: new Date().toISOString(),
  ok: false,
  evidence: {
    credentialLength: apiKey?.length ?? 0,
    credentialShape: "JWT (RS256) — see scripts/electron/probe-minimax-upstream.mjs header",
    attempts: [],
  },
};

const cases = [
  {
    label: "anthropic-messages-bearer",
    url: "https://api.minimaxi.com/anthropic/v1/messages",
    headers: {
      "content-type": "application/json",
      "anthropic-version": "2023-06-01",
      authorization: `Bearer ${apiKey}`,
    },
    model: "MiniMax-M3",
  },
  {
    label: "anthropic-messages-x-api-key",
    url: "https://api.minimaxi.com/anthropic/v1/messages",
    headers: {
      "content-type": "application/json",
      "anthropic-version": "2023-06-01",
      "X-Api-Key": apiKey,
    },
    model: "MiniMax-M3",
  },
  {
    label: "anthropic-messages-x-api-key-M2.7",
    url: "https://api.minimaxi.com/anthropic/v1/messages",
    headers: {
      "content-type": "application/json",
      "anthropic-version": "2023-06-01",
      "X-Api-Key": apiKey,
    },
    model: "MiniMax-M2.7",
  },
  {
    label: "openai-chat-bearer-MiniMax-M3",
    url: "https://api.minimaxi.com/v1/chat/completions",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    model: "MiniMax-M3",
  },
  {
    label: "openai-chat-bearer-MiniMax-Text-01",
    url: "https://api.minimaxi.com/v1/chat/completions",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    model: "MiniMax-Text-01",
  },
];

let saw2xx = false;
for (const c of cases) {
  const body = JSON.stringify({
    model: c.model,
    max_tokens: 16,
    messages: [{ role: "user", content: "Reply with the single word PONG." }],
  });
  const t0 = Date.now();
  try {
    const res = await fetch(c.url, { method: "POST", headers: c.headers, body });
    const text = await res.text();
    if (res.status >= 200 && res.status < 300) saw2xx = true;
    report.evidence.attempts.push({
      case: c.label,
      url: c.url,
      model: c.model,
      status: res.status,
      ms: Date.now() - t0,
      body: text.slice(0, 400),
    });
  } catch (err) {
    report.evidence.attempts.push({
      case: c.label,
      url: c.url,
      error: String(err),
    });
  }
}

report.ok = saw2xx;
console.log(JSON.stringify(report, null, 2));
