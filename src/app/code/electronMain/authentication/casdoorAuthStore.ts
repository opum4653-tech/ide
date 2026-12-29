/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolveUserDataDir } from "../agent/workerBridge";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { openStorageSync, SettingsDocumentStore } from "@app/storage";
import {
  buildCasdoorTenantContext,
  type CasdoorIdentity,
  type OidcConfig,
} from "@app/authCasdoor";

const CASDOOR_PROFILES = {
  dev: {
    issuer: "",
    clientId: "",
    redirectUri: "casdoor://localhost/callback",
  },
  selfHosted: {
    issuer: "",
    clientId: "",
    redirectUri: "casdoor://localhost/callback",
  },
} as const;

type CasdoorProfileName = keyof typeof CASDOOR_PROFILES;

function resolveCasdoorProfile(): CasdoorProfileName {
  const raw = process.env.APP_CASDOOR_PROFILE;
  if (raw === "dev" || raw === "selfHosted") return raw;
  if (process.env.NODE_ENV === "production") return "selfHosted";
  return "dev";
}

const CASDOOR_PROFILE = CASDOOR_PROFILES[resolveCasdoorProfile()];
export const DEFAULT_ISSUER = CASDOOR_PROFILE.issuer;
export const DEFAULT_CLIENT_ID = CASDOOR_PROFILE.clientId;
export const DEFAULT_REDIRECT_URI = CASDOOR_PROFILE.redirectUri;
const CONFIG_NAMESPACE = "casdoor:config";
const SESSION_NAMESPACE = "casdoor:session";
const SESSION_STORAGE_APP_VERSION = "app-casdoor-auth";
const LEGACY_CONFIG_FILE = "casdoor-config.json";
const LEGACY_SESSION_FILE = "casdoor-session.json";
export const FLOW_TIMEOUT_MS = 10 * 60_000;
export const NETWORK_TIMEOUT_MS = 15_000;
export const LOGIN_CAPABILITIES_TTL_MS = 60_000;

let authSettingsStore: SettingsDocumentStore | null = null;

function requireUserDataDir(): string {
  const dir = resolveUserDataDir();
  if (!dir) throw new Error("userData directory unavailable");
  return dir;
}

function authStoragePath(): string {
  return join(requireUserDataDir(), "app.sqlite");
}

function openAuthSettingsStore(): SettingsDocumentStore {
  if (authSettingsStore) return authSettingsStore;
  const opened = openStorageSync({ filePath: authStoragePath(), appVersion: SESSION_STORAGE_APP_VERSION });
  authSettingsStore = new SettingsDocumentStore(opened.driver);
  return authSettingsStore;
}

export function resetAuthSettingsStoreForTests(): void {
  authSettingsStore = null;
}

export type CasdoorEndpoints = {
  issuer?: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint?: string;
  end_session_endpoint?: string;
  introspection_endpoint?: string;
  jwks_uri?: string;
};

export interface CasdoorAuthConfig {
  issuer: string;
  clientId: string;
  redirectUri: string;
  scope: string;
  smsProviderHint: string;
  wechatProviderHint: string;
  managementUrl: string;
  enforcerId?: string;
  configured: boolean;
  reason?: string;
}

export interface CasdoorSessionView {
  status: "signed_out" | "signed_in" | "configuration_needed" | "error";
  config: CasdoorAuthConfig;
  identity: CasdoorIdentity | null;
  expiresAt?: number;
  provider?: string;
  pendingProvider?: string;
  error?: string;
  tenantContext: ReturnType<typeof buildCasdoorTenantContext>;
}

export interface WeKnoraExchangeToken {
  accessToken: string;
  tokenType: "Bearer";
  expiresIn: number;
  audience: string;
  tenantId: string;
}

export type PersistedConfig = Partial<Omit<CasdoorAuthConfig, "configured" | "reason">>;
export type PersistedSession = { refreshToken: string; expiresAt?: number; provider?: string; activeTenantId?: string };
export type PendingFlow = {
  state: string;
  nonce: string;
  verifier: string;
  provider?: string;
  expiresAt: number;
  endpoints: CasdoorEndpoints;
  config: OidcConfig;
};

export function trimSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

export function firstText(...values: unknown[]): string | undefined {
  return values.find((value): value is string => typeof value === "string" && value.trim().length > 0)?.trim();
}

export function parseHttpUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    if (url.username || url.password) return null;
    if (url.protocol === "https:") return url;
    const host = url.hostname.toLowerCase();
    if (url.protocol === "http:" && (host === "localhost" || host === "127.0.0.1" || host === "::1")) {
      return url;
    }
    return null;
  } catch {
    return null;
  }
}

export function isValidRedirectUri(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol.toLowerCase() === "casdoor:"
      && url.hostname.toLowerCase() === "localhost"
      && !url.port
      && !url.username
      && !url.password
      && url.pathname === "/callback"
      && !url.search
      && !url.hash;
  } catch {
    return false;
  }
}

function safeJsonParse<T>(value: string | undefined): T | null {
  try {
    return value ? JSON.parse(value) as T : null;
  } catch {
    return null;
  }
}

function legacyConfigPath(): string {
  return join(requireUserDataDir(), LEGACY_CONFIG_FILE);
}

function legacySessionPath(): string {
  return join(requireUserDataDir(), LEGACY_SESSION_FILE);
}

async function readLegacySetting<T>(
  legacyPath: string,
  validate: (parsed: T | null) => boolean,
  namespace: string,
): Promise<T | null> {
  let raw: string;
  try {
    raw = await readFile(legacyPath, "utf8");
  } catch {
    return null;
  }
  try {
    const parsed = safeJsonParse<T>(raw);
    if (parsed && validate(parsed)) {
      openAuthSettingsStore().set(namespace, parsed as unknown as Record<string, unknown>);
    }
    return parsed;
  } catch {
    return null;
  } finally {
    try { await rm(legacyPath, { force: true }); } catch { }
  }
}

export async function readPersistedConfig(): Promise<PersistedConfig | null> {
  const stored = openAuthSettingsStore().get(CONFIG_NAMESPACE);
  if (stored && typeof stored === "object" && Object.keys(stored).length > 0) {
    return stored as PersistedConfig;
  }
  return readLegacySetting<PersistedConfig>(legacyConfigPath(), () => true, CONFIG_NAMESPACE);
}

export function writePersistedConfig(next: PersistedConfig): void {
  openAuthSettingsStore().set(CONFIG_NAMESPACE, next as Record<string, unknown>);
}

export async function readPersistedSession(): Promise<PersistedSession | null> {
  const stored = openAuthSettingsStore().get(SESSION_NAMESPACE);
  if (stored && typeof stored === "object" && Object.keys(stored).length > 0) {
    return stored as unknown as PersistedSession;
  }
  return readLegacySetting<PersistedSession>(
    legacySessionPath(),
    (parsed) => Boolean(parsed && typeof parsed.refreshToken === "string" && parsed.refreshToken.length > 0),
    SESSION_NAMESPACE,
  );
}

export function writePersistedSession(data: PersistedSession): void {
  openAuthSettingsStore().set(SESSION_NAMESPACE, data as unknown as Record<string, unknown>);
}

export async function clearPersistedSession(): Promise<void> {
  openAuthSettingsStore().delete(SESSION_NAMESPACE);
  try { await rm(legacySessionPath(), { force: true }); } catch { }
}

export async function loadCasdoorAuthConfig(): Promise<CasdoorAuthConfig> {
  const environment: PersistedConfig = {
    issuer: process.env.APP_CASDOOR_ISSUER,
    clientId: process.env.APP_CASDOOR_CLIENT_ID,
    redirectUri: process.env.APP_CASDOOR_REDIRECT_URI,
    scope: process.env.APP_CASDOOR_SCOPE,
    smsProviderHint: process.env.APP_CASDOOR_SMS_HINT,
    wechatProviderHint: process.env.APP_CASDOOR_WECHAT_HINT,
    managementUrl: process.env.APP_CASDOOR_MANAGEMENT_URL,
    enforcerId: process.env.APP_CASDOOR_ENFORCER_ID,
  };
  const persisted = await readPersistedConfig();
  const issuer = trimSlash(firstText(environment.issuer, persisted?.issuer, DEFAULT_ISSUER) ?? DEFAULT_ISSUER);
  const clientId = firstText(environment.clientId, persisted?.clientId, DEFAULT_CLIENT_ID) ?? DEFAULT_CLIENT_ID;
  const redirectUri = firstText(environment.redirectUri, persisted?.redirectUri, DEFAULT_REDIRECT_URI) ?? DEFAULT_REDIRECT_URI;
  const scope = firstText(environment.scope, persisted?.scope, "openid profile email phone offline_access") ?? "openid profile email phone offline_access";
  const smsProviderHint = firstText(environment.smsProviderHint, persisted?.smsProviderHint, "Verification code") ?? "Verification code";
  const wechatProviderHint = firstText(environment.wechatProviderHint, persisted?.wechatProviderHint, "Wechat") ?? "Wechat";
  const managementUrl = firstText(environment.managementUrl, persisted?.managementUrl, `${issuer}/`) ?? `${issuer}/`;
  const enforcerId = firstText(environment.enforcerId, persisted?.enforcerId);
  const issuerUrl = parseHttpUrl(issuer);
  const managementUrlObject = parseHttpUrl(managementUrl);
  const configured = Boolean(
    clientId
    && scope.split(/\s+/).includes("openid")
    && issuerUrl && !issuerUrl.search && !issuerUrl.hash
    && isValidRedirectUri(redirectUri)
    && managementUrlObject && !managementUrlObject.search && !managementUrlObject.hash
    && managementUrlObject.origin === issuerUrl.origin,
  );
  return {
    issuer,
    clientId,
    redirectUri,
    scope,
    smsProviderHint,
    wechatProviderHint,
    managementUrl,
    ...(enforcerId ? { enforcerId } : {}),
    configured,
    reason: configured ? undefined : "Invalid Casdoor configuration: check issuer, client ID, management URL, and casdoor://localhost/callback",
  };
}

export function buildDefaultCasdoorConfig(): CasdoorAuthConfig {
  const issuer = DEFAULT_ISSUER;
  return {
    issuer,
    clientId: DEFAULT_CLIENT_ID,
    redirectUri: DEFAULT_REDIRECT_URI,
    scope: "openid profile email phone offline_access",
    smsProviderHint: "Verification code",
    wechatProviderHint: "Wechat",
    managementUrl: `${issuer}/`,
    configured: false,
    reason: "Configure a Casdoor client ID via Account settings or APP_CASDOOR_CLIENT_ID",
  };
}
