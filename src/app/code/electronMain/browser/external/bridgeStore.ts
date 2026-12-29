/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LRUCache } from "lru-cache";
import { agentHome } from "@app/storage";
import type { BridgeConfig } from "./types";

const bridgeConfigCache = new LRUCache<string, BridgeConfig>({
  max: 8,
  ttl: 30_000,
});

export const DEFAULT_BRIDGE_PORT = 47823;
// Keep in sync with resources/extensions/ninide-browser-bridge/src/shared/config.js.
export const DEFAULT_BRIDGE_TOKEN = "ninide-bridge-local-9f4c2e7a1b8d6c3e5a0f7b2d4c9e1a6b";
const DEFAULT_BRIDGE_CONFIG: BridgeConfig = { port: DEFAULT_BRIDGE_PORT, token: DEFAULT_BRIDGE_TOKEN };

function bridgeDir(baseDir?: string): string {
  return baseDir ?? join(agentHome(), "browser");
}

function bridgeConfigPath(baseDir?: string): string {
  return join(bridgeDir(baseDir), "bridge.json");
}

function sanitize(raw: unknown): BridgeConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as { port?: unknown; token?: unknown };
  const port = Number(value.port);
  const token = typeof value.token === "string" ? value.token.trim() : "";
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || !token) return null;
  return { port, token };
}

export function saveBridgeConfig(config: BridgeConfig, baseDir?: string): BridgeConfig {
  const clean = sanitize(config) ?? { ...DEFAULT_BRIDGE_CONFIG };
  const dir = bridgeDir(baseDir);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(bridgeConfigPath(baseDir), JSON.stringify(clean, null, 2), "utf8");
  bridgeConfigCache.set(bridgeConfigPath(baseDir), clean);
  return clean;
}

export function loadBridgeConfig(baseDir?: string): BridgeConfig {
  const path = bridgeConfigPath(baseDir);
  const cached = bridgeConfigCache.get(path);
  if (cached) return cached;
  if (existsSync(path)) {
    try {
      const parsed = sanitize(JSON.parse(readFileSync(path, "utf8")));
      if (parsed) {
        bridgeConfigCache.set(path, parsed);
        return parsed;
      }
    } catch {
      // fall through and create a new config
    }
  }
  return saveBridgeConfig({ ...DEFAULT_BRIDGE_CONFIG }, baseDir);
}
