/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  getSafeStorageViaBridge,
  openExternalUrlViaBridge,
  setAsDefaultProtocolClientViaBridge,
} from "../agentSlot/workerBridge";
import {
  authorizeCasdoorTenant,
  buildCasdoorTenantContext,
  casdoorTenantMembership,
  generatePkceS256,
  generateState,
  isCasdoorCallbackUrl,
  parseAuthCallback,
  buildAuthorizationUrl,
  type CasdoorAuthorizationDecision,
  type CasdoorAuthorizationRequirement,
  type CasdoorCapability,
  type CasdoorIdentity,
  type CasdoorLifecycleKind,
  type CasdoorLoginCapabilities,
  type CasdoorResourceAuthorizationRequest,
  type OidcConfig,
  type TokenResponse,
} from "@app/auth-casdoor";
import { casdoorAudit } from "./casdoorAudit";
import {
  buildDefaultCasdoorConfig,
  clearPersistedSession,
  firstText,
  FLOW_TIMEOUT_MS,
  isValidRedirectUri,
  loadCasdoorAuthConfig,
  LOGIN_CAPABILITIES_TTL_MS,
  parseHttpUrl,
  readPersistedSession,
  resetAuthSettingsStoreForTests,
  writePersistedConfig,
  writePersistedSession,
  type CasdoorAuthConfig,
  type CasdoorEndpoints,
  type CasdoorSessionView,
  type PendingFlow,
  type PersistedConfig,
  type PersistedSession,
  type WeKnoraExchangeToken,
} from "./casdoorAuthStore";
import {
  discoverCasdoorEndpoints,
  exchangeCasdoorAuthorizationCode,
  fetchCasdoorWithTimeout,
  probeCasdoorLoginCapabilities,
  refreshWeKnoraToken,
  requestWeKnoraExchangeToken,
  resolveCasdoorIdentityFromToken,
} from "./casdoorAuthToken";
import {
  enforceRemoteCasdoorResource,
  evaluateAuthorizationDecision,
  throwCasdoorAuthorizationError,
} from "./casdoorAuthPolicy";

export { resetAuthSettingsStoreForTests, type CasdoorAuthConfig, type CasdoorSessionView, type WeKnoraExchangeToken };

export class CasdoorAuthService {
  private readonly pending = new Map<string, PendingFlow>();
  private config: CasdoorAuthConfig;
  private endpoints: CasdoorEndpoints | null = null;
  private identity: CasdoorIdentity | null = null;
  private accessToken: string | null = null;
  private expiresAt: number | undefined;
  private provider: string | undefined;
  private lastError: string | undefined;
  private refreshToken: string | null = null;
  private activeTenantId: string | undefined;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  private refreshPromise: Promise<CasdoorSessionView> | null = null;
  private loginCapabilities: CasdoorLoginCapabilities | null = null;
  private statusListener: ((kind: CasdoorLifecycleKind) => void) | null = null;
  private readonly statusListeners = new Set<(kind: CasdoorLifecycleKind) => void>();

  constructor() {
    this.config = buildDefaultCasdoorConfig();
  }

  setStatusListener(listener: ((kind: CasdoorLifecycleKind) => void) | null): void {
    this.statusListener = listener;
  }

  onStatusChange(listener: (kind: CasdoorLifecycleKind) => void): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private notifyStatusChange(kind: CasdoorLifecycleKind = "state-change"): void {
    this.statusListener?.(kind);
    for (const listener of [...this.statusListeners]) {
      try {
        listener(kind);
      } catch {
        // Isolate subscriber errors so primary lifecycle listeners continue unaffected
      }
    }
  }

  private installProtocolRegistration(): void {
    if (process.defaultApp) {
      setAsDefaultProtocolClientViaBridge("casdoor", process.execPath, [process.argv[1]]);
    } else {
      setAsDefaultProtocolClientViaBridge("casdoor");
    }
  }

  async init(): Promise<void> {
    this.config = await loadCasdoorAuthConfig();
    this.loginCapabilities = null;
    this.installProtocolRegistration();
    if (this.config.configured) await this.loadPersistedSession();
    else await this.clearSession();
  }

  getConfig(): CasdoorAuthConfig {
    return { ...this.config, clientId: this.config.clientId ? "configured" : "" };
  }

  async saveConfig(patch: Partial<PersistedConfig>): Promise<CasdoorAuthConfig> {
    const next: PersistedConfig = {
      issuer: firstText(patch.issuer, this.config.issuer) ?? this.config.issuer,
      clientId: firstText(patch.clientId, this.config.clientId) ?? this.config.clientId,
      redirectUri: firstText(patch.redirectUri, this.config.redirectUri) ?? this.config.redirectUri,
      scope: firstText(patch.scope, this.config.scope) ?? this.config.scope,
      smsProviderHint: firstText(patch.smsProviderHint, this.config.smsProviderHint) ?? this.config.smsProviderHint,
      wechatProviderHint: firstText(patch.wechatProviderHint, this.config.wechatProviderHint) ?? this.config.wechatProviderHint,
      managementUrl: firstText(patch.managementUrl, this.config.managementUrl) ?? this.config.managementUrl,
      enforcerId: firstText(patch.enforcerId, this.config.enforcerId),
    };
    const issuerUrl = parseHttpUrl(String(next.issuer ?? ""));
    const managementUrl = parseHttpUrl(String(next.managementUrl ?? ""));
    const scope = String(next.scope ?? "").trim();
    if (
      !next.clientId?.trim() || !scope.split(/\s+/).includes("openid")
      || !issuerUrl || issuerUrl.search || issuerUrl.hash
      || !isValidRedirectUri(String(next.redirectUri ?? ""))
      || !managementUrl || managementUrl.search || managementUrl.hash || managementUrl.origin !== issuerUrl.origin
    ) {
      throw new Error("Invalid Casdoor configuration: issuer, client ID, management URL, and redirect URI must be valid and share the same origin");
    }
    const configChanged = next.issuer !== this.config.issuer || next.clientId !== this.config.clientId || next.redirectUri !== this.config.redirectUri;
    writePersistedConfig(next);
    this.config = await loadCasdoorAuthConfig();
    this.endpoints = null;
    this.loginCapabilities = null;
    this.lastError = undefined;
    if (configChanged) await this.clearSession();
    this.notifyStatusChange(configChanged ? "config-change" : "state-change");
    return this.getConfig();
  }

  private async discover(): Promise<CasdoorEndpoints> {
    if (this.endpoints) return this.endpoints;
    this.endpoints = await discoverCasdoorEndpoints(this.config.issuer);
    return this.endpoints;
  }

  async getIntrospectionEndpoint(): Promise<string> {
    const endpoint = (await this.discover()).introspection_endpoint;
    if (!endpoint) throw new Error("Casdoor discovery did not provide introspection_endpoint");
    return endpoint;
  }

  async startLogin(provider: "default" | "sms" | "wechat"): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
    if (provider !== "default" && provider !== "sms" && provider !== "wechat") return { ok: false, error: "Unsupported Casdoor login provider" };
    if (!this.config.configured) return { ok: false, error: this.config.reason ?? "Casdoor is not configured" };
    try {
      const capabilities = await this.getLoginCapabilities();
      const capability = provider === "default" ? capabilities.enterprise : provider === "sms" ? capabilities.sms : capabilities.wechat;
      if (!capability.enabled) throw new Error(capability.reason ?? `Casdoor ${provider} login is not configured`);
      const endpoints = await this.discover();
      const verifier = generateState(48);
      const pkce = await generatePkceS256(verifier);
      if (pkce.codeChallengeMethod !== "S256") throw new Error("PKCE S256 is not supported in this runtime environment");
      const state = generateState(32);
      const nonce = generateState(32);
      const providerHint = provider === "sms" ? this.config.smsProviderHint : (capabilities.wechat.providerHint ?? this.config.wechatProviderHint);
      const config: OidcConfig = {
        authorizationEndpoint: endpoints.authorization_endpoint,
        tokenEndpoint: endpoints.token_endpoint,
        clientId: this.config.clientId,
        redirectUri: this.config.redirectUri,
        scope: this.config.scope,
        providerHint: provider === "wechat" ? providerHint : undefined,
        signinMethod: provider === "sms" ? providerHint : undefined,
      };
      this.pending.clear();
      this.pending.set(state, { state, nonce, verifier, provider, expiresAt: Date.now() + FLOW_TIMEOUT_MS, endpoints, config });
      const url = buildAuthorizationUrl(config, pkce, state, nonce);
      this.lastError = undefined;
      await openExternalUrlViaBridge(url);
      return { ok: true, url };
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      return { ok: false, error: this.lastError };
    }
  }

  async getLoginCapabilities(): Promise<CasdoorLoginCapabilities> {
    if (this.loginCapabilities && Date.now() - this.loginCapabilities.checkedAt < LOGIN_CAPABILITIES_TTL_MS) {
      return this.loginCapabilities;
    }
    const { capabilities, cacheable } = await probeCasdoorLoginCapabilities(this.config);
    if (cacheable) this.loginCapabilities = capabilities;
    return capabilities;
  }

  async handleCallback(callbackUrl: string): Promise<void> {
    if (!isCasdoorCallbackUrl(callbackUrl, this.config.redirectUri)) {
      this.lastError = "Login callback URL mismatch";
      return;
    }
    const callback = parseAuthCallback(callbackUrl);
    const callbackState = callback.state;
    const flow = callbackState ? this.pending.get(callbackState) : undefined;
    if (!callbackState || !flow || flow.expiresAt < Date.now()) {
      this.lastError = "Login callback expired or invalid state";
      if (callbackState) this.pending.delete(callbackState);
      return;
    }
    this.pending.delete(callbackState);
    if (callback.error || !callback.code || callbackState !== flow.state) {
      this.lastError = callback.error || "Casdoor did not return an authorization code";
      return;
    }
    try {
      if (!isCasdoorCallbackUrl(callbackUrl, flow.config.redirectUri)) throw new Error("Login callback URL mismatch");
      const token = await exchangeCasdoorAuthorizationCode(flow, callback.code);
      const identity = await resolveCasdoorIdentityFromToken(this.config, flow.endpoints, token, flow.provider, flow.nonce);
      this.identity = identity;
      this.accessToken = token.accessToken;
      this.refreshToken = token.refreshToken ?? null;
      this.expiresAt = Date.now() + (token.expiresIn ?? 3600) * 1000;
      this.provider = flow.provider;
      this.activeTenantId = buildCasdoorTenantContext(identity, this.activeTenantId).activeTenantId;
      this.lastError = undefined;
      void casdoorAudit.record({ event: "login", outcome: "success", subject: identity.subject, tenantId: this.activeTenantId, provider: flow.provider });
      await this.persistSession();
      this.scheduleRefresh();
      this.notifyStatusChange("login");
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      void casdoorAudit.record({ event: "login", outcome: "failure", provider: flow.provider, reason: this.lastError });
      this.notifyStatusChange("login-failed");
    }
  }

  private async persistSession(): Promise<void> {
    const safeStorage = getSafeStorageViaBridge();
    if (!this.refreshToken || !safeStorage?.isEncryptionAvailable()) {
      await clearPersistedSession();
      return;
    }
    const data: PersistedSession = {
      refreshToken: safeStorage.encryptString(this.refreshToken).toString("base64"),
      expiresAt: this.expiresAt,
      provider: this.provider,
      activeTenantId: this.activeTenantId,
    };
    writePersistedSession(data);
  }

  private async loadPersistedSession(): Promise<void> {
    try {
      const safeStorage = getSafeStorageViaBridge();
      const data = await readPersistedSession();
      if (!data || !safeStorage?.isEncryptionAvailable()) return;
      this.refreshToken = safeStorage.decryptString(Buffer.from(data.refreshToken, "base64"));
      this.expiresAt = data.expiresAt;
      this.provider = data.provider;
      this.activeTenantId = data.activeTenantId;
      await this.refresh();
    } catch {
      await this.clearSession();
    }
  }

  async refresh(): Promise<CasdoorSessionView> {
    if (!this.refreshToken) return this.status();
    if (this.refreshPromise) return this.refreshPromise;
    this.refreshPromise = this.runRefresh().finally(() => {
      this.refreshPromise = null;
    });
    return this.refreshPromise;
  }

  private async runRefresh(): Promise<CasdoorSessionView> {
    if (!this.refreshToken) return this.status();
    try {
      const previousTenantId = this.activeTenantId;
      const endpoints = await this.discover();
      const body = new URLSearchParams({ grant_type: "refresh_token", refresh_token: this.refreshToken, client_id: this.config.clientId });
      const secret = process.env.APP_CASDOOR_CLIENT_SECRET;
      if (secret) body.set("client_secret", secret);
      const response = await fetchCasdoorWithTimeout(endpoints.token_endpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body });
      const json = await response.json().catch(() => null) as Record<string, unknown> | null;
      if (!response.ok || !json || typeof json.access_token !== "string") throw new Error("Casdoor session refresh failed");
      const token: TokenResponse = {
        accessToken: json.access_token,
        refreshToken: typeof json.refresh_token === "string" ? json.refresh_token : undefined,
        idToken: typeof json.id_token === "string" ? json.id_token : undefined,
        expiresIn: typeof json.expires_in === "number" ? json.expires_in : undefined,
      };
      const identity = await resolveCasdoorIdentityFromToken(this.config, endpoints, token, this.provider, undefined, false, this.identity);
      if (previousTenantId && !casdoorTenantMembership(identity, previousTenantId)) throw new Error("Current Casdoor tenant membership is no longer valid");
      this.identity = identity;
      this.activeTenantId = buildCasdoorTenantContext(identity, this.activeTenantId).activeTenantId;
      this.accessToken = token.accessToken;
      if (typeof json.refresh_token === "string") this.refreshToken = json.refresh_token;
      this.expiresAt = Date.now() + (typeof json.expires_in === "number" ? json.expires_in : 3600) * 1000;
      await this.persistSession();
      this.scheduleRefresh();
      this.notifyStatusChange("refresh");
      return this.status();
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      await this.clearSession();
      this.notifyStatusChange("session-invalidated");
      return this.status();
    }
  }

  async revalidateCurrentSession(): Promise<CasdoorSessionView> {
    if (!this.identity || !this.accessToken) return this.status();
    if (this.refreshToken) return this.refresh();
    try {
      const previousTenantId = this.activeTenantId;
      const endpoints = await this.discover();
      const identity = await resolveCasdoorIdentityFromToken(this.config, endpoints, { accessToken: this.accessToken }, this.provider, undefined, false, this.identity);
      if (previousTenantId && !casdoorTenantMembership(identity, previousTenantId)) throw new Error("Current Casdoor tenant membership is no longer valid");
      this.identity = identity;
      this.activeTenantId = buildCasdoorTenantContext(identity, this.activeTenantId).activeTenantId;
      this.notifyStatusChange("refresh");
      return this.status();
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      await this.clearSession();
      this.notifyStatusChange("session-invalidated");
      return this.status();
    }
  }

  async logout(): Promise<{ ok: true }> {
    const endpoint = this.endpoints?.end_session_endpoint;
    const identity = this.identity;
    const tenantId = this.activeTenantId;
    this.lastError = undefined;
    await this.clearSession();
    void casdoorAudit.record({ event: "logout", outcome: "success", subject: identity?.subject, tenantId });
    if (endpoint) {
      const url = new URL(endpoint);
      url.searchParams.set("post_logout_redirect_uri", this.config.redirectUri);
      await openExternalUrlViaBridge(url.toString());
    }
    this.notifyStatusChange("logout");
    return { ok: true };
  }

  private async clearSession(): Promise<void> {
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.refreshPromise = null;
    this.refreshTimer = null;
    this.pending.clear();
    this.identity = null;
    this.accessToken = null;
    this.refreshToken = null;
    this.expiresAt = undefined;
    this.provider = undefined;
    this.activeTenantId = undefined;
    await clearPersistedSession();
  }

  private scheduleRefresh(): void {
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    if (!this.refreshToken || !this.expiresAt) return;
    const delay = Math.max(10_000, this.expiresAt - Date.now() - 60_000);
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      void this.refresh();
    }, delay);
  }

  status(): CasdoorSessionView {
    const tenantContext = buildCasdoorTenantContext(this.identity, this.activeTenantId);
    const pendingProvider = [...this.pending.values()].find((flow) => flow.expiresAt > Date.now())?.provider;
    if (!this.config.configured) return { status: "configuration_needed", config: this.getConfig(), identity: null, error: this.lastError, tenantContext };
    if (this.identity && this.expiresAt && this.expiresAt > Date.now()) return { status: "signed_in", config: this.getConfig(), identity: this.identity, expiresAt: this.expiresAt, provider: this.provider, tenantContext };
    return { status: this.lastError ? "error" : "signed_out", config: this.getConfig(), identity: null, pendingProvider, error: this.lastError, tenantContext };
  }

  can(capability: CasdoorCapability): boolean {
    const status = this.status();
    if (!status.identity) return false;
    return authorizeCasdoorTenant(status.identity, status.tenantContext.activeTenantId, { capability }).allowed;
  }

  assertCapability(capability: CasdoorCapability, message = `Current account lacks ${capability} permission`): void {
    if (!this.config.configured) return;
    const decision = this.authorizationDecision({ capability });
    if (!decision.allowed) throwCasdoorAuthorizationError(decision, message, false);
  }

  authorize(requirement: CasdoorAuthorizationRequirement): boolean {
    return this.authorizationDecision(requirement).allowed;
  }

  authorizationDecision(requirement: CasdoorAuthorizationRequirement): CasdoorAuthorizationDecision {
    return evaluateAuthorizationDecision(this.status(), requirement);
  }

  assertAuthorized(requirement: CasdoorAuthorizationRequirement, message = "Current account lacks permission to access this tenant resource"): void {
    if (!this.config.configured) return;
    const decision = this.authorizationDecision(requirement);
    if (!decision.allowed) throwCasdoorAuthorizationError(decision, message, true);
  }

  authorizeResource(request: CasdoorResourceAuthorizationRequest): boolean {
    const status = this.status();
    if (request.tenantId && request.tenantId !== status.tenantContext.activeTenantId) {
      void casdoorAudit.record({
        event: "authorization",
        outcome: "deny",
        subject: status.identity?.subject,
        tenantId: status.tenantContext.activeTenantId,
        resource: request.resource,
        action: request.action,
        reason: "tenant_context_mismatch",
      });
      return false;
    }
    return this.authorize({ resource: request.resource, resourceId: request.resourceId, action: request.action });
  }

  async authorizeResourceRemotely(request: CasdoorResourceAuthorizationRequest): Promise<boolean> {
    return enforceRemoteCasdoorResource(this.config, this.status(), request, (req) => this.authorizeResource(req));
  }

  async exchangeForWeKnora(weknoraTenantId: string, sessionId?: string): Promise<WeKnoraExchangeToken> {
    return requestWeKnoraExchangeToken(this.getAccessToken(), this.status().tenantContext.activeTenantId, weknoraTenantId, sessionId);
  }

  async refreshWeKnoraExchangeToken(current: WeKnoraExchangeToken, sessionId?: string): Promise<WeKnoraExchangeToken> {
    return refreshWeKnoraToken(current, sessionId);
  }

  assertResourceAuthorized(request: CasdoorResourceAuthorizationRequest, message = "Current account lacks permission to access this tenant resource"): void {
    if (!this.config.configured) return;
    if (!this.authorizeResource(request)) {
      const decision = this.authorizationDecision({ resource: request.resource, resourceId: request.resourceId, action: request.action });
      throwCasdoorAuthorizationError(decision, message, true);
    }
  }

  selectTenant(tenantId: string): CasdoorSessionView {
    const normalized = tenantId.trim();
    const status = this.status();
    if (!status.identity) throw new Error("Sign in with an enterprise Casdoor account first");
    if (!normalized || !status.tenantContext.availableTenantIds.includes(normalized)) {
      throw new Error("Current account does not belong to the selected tenant");
    }
    this.activeTenantId = normalized;
    void casdoorAudit.record({ event: "tenant.switch", outcome: "success", subject: status.identity.subject, tenantId: normalized });
    void this.persistSession();
    this.notifyStatusChange("tenant-switch");
    return this.status();
  }

  getAccessToken(): string | null {
    if (!this.identity || !this.accessToken || !this.expiresAt) return null;
    if (this.expiresAt <= Date.now()) return null;
    return this.accessToken;
  }

  async handleExternalRevocation(tenantId: string, subject: string, reason?: string): Promise<void> {
    const status = this.status();
    const normalizedTenant = tenantId.trim();
    const normalizedSubject = subject.trim();
    if (!normalizedTenant || !normalizedSubject) return;
    const active = status.tenantContext.activeTenantId;
    if (status.identity && active === normalizedTenant && status.identity.subject === normalizedSubject) {
      this.lastError = `Tenant administrator revoked access for this account: ${reason?.trim() || "Contact your administrator"}`;
      this.identity = null;
      this.accessToken = null;
      this.refreshToken = null;
      this.expiresAt = 0;
      this.activeTenantId = undefined;
      await this.persistSession();
      void casdoorAudit.record({ event: "session.invalidated", outcome: "success", tenantId: normalizedTenant, subject: normalizedSubject, resource: `member/${normalizedSubject}`, action: "revoke", reason: reason?.trim() });
      this.notifyStatusChange("member-revoked");
    }
  }
}

let _casdoorAuthInstance: CasdoorAuthService | undefined;
function ensureCasdoorAuthInstance(): CasdoorAuthService {
  if (!_casdoorAuthInstance) _casdoorAuthInstance = new CasdoorAuthService();
  return _casdoorAuthInstance;
}

export const casdoorAuth: CasdoorAuthService = new Proxy({} as CasdoorAuthService, {
  get(_target, prop) {
    const instance = ensureCasdoorAuthInstance();
    const value = Reflect.get(instance, prop, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  },
  set(_target, prop, value) {
    const instance = ensureCasdoorAuthInstance();
    Reflect.set(instance, prop, value, instance);
    return true;
  },
  has(_target, prop) {
    return Reflect.has(ensureCasdoorAuthInstance(), prop);
  },
  defineProperty(_target, prop, descriptor) {
    Reflect.defineProperty(ensureCasdoorAuthInstance(), prop, descriptor);
    return true;
  },
  getOwnPropertyDescriptor(_target, prop) {
    return Reflect.getOwnPropertyDescriptor(ensureCasdoorAuthInstance(), prop);
  },
});

export function _resetCasdoorAuthForTests(): void {
  _casdoorAuthInstance = undefined;
}
