/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createPublicKey, createVerify } from "node:crypto";
import {
  casdoorCapabilityError,
  decodeJwtHeader,
  decodeJwtPayload,
  deriveCasdoorLoginCapabilities,
  joseEcdsaSignatureToDer,
  mergeCasdoorClaims,
  normalizeCasdoorClaims,
  restrictCasdoorClaimsFromUserinfo,
  validateIdTokenClaims,
  type CasdoorApplicationLoginInfo,
  type CasdoorIdentity,
  type CasdoorLoginCapabilities,
  type TokenResponse,
} from "@ninide/auth-casdoor";
import {
  NETWORK_TIMEOUT_MS,
  parseHttpUrl,
  trimSlash,
  type CasdoorAuthConfig,
  type CasdoorEndpoints,
  type PendingFlow,
  type WeKnoraExchangeToken,
} from "./casdoorAuthStore";

export async function fetchCasdoorWithTimeout(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return fetch(input, { ...init, signal: AbortSignal.timeout(NETWORK_TIMEOUT_MS) });
}

export async function discoverCasdoorEndpoints(issuer: string): Promise<CasdoorEndpoints> {
  const response = await fetchCasdoorWithTimeout(`${issuer}/.well-known/openid-configuration`);
  if (!response.ok) throw new Error(`Casdoor discovery failed (${response.status})`);
  const json = await response.json() as Partial<CasdoorEndpoints>;
  if (!json.authorization_endpoint || !json.token_endpoint) throw new Error("Casdoor discovery lacks OAuth endpoints");
  const issuerUrl = parseHttpUrl(issuer);
  if (!issuerUrl) throw new Error("Invalid Casdoor issuer URL");
  if (typeof json.issuer !== "string" || trimSlash(json.issuer) !== issuer) {
    throw new Error("Casdoor discovery issuer does not match configuration");
  }
  for (const endpoint of [json.authorization_endpoint, json.token_endpoint, json.userinfo_endpoint, json.end_session_endpoint, json.introspection_endpoint, json.jwks_uri]) {
    if (!endpoint) continue;
    const endpointUrl = parseHttpUrl(endpoint);
    if (!endpointUrl || endpointUrl.origin !== issuerUrl.origin) throw new Error("Casdoor discovery returned an untrusted endpoint");
  }
  return json as CasdoorEndpoints;
}

export async function probeCasdoorLoginCapabilities(config: CasdoorAuthConfig): Promise<{ capabilities: CasdoorLoginCapabilities; cacheable: boolean }> {
  if (!config.configured) {
    return { capabilities: casdoorCapabilityError(config.reason ?? "Casdoor is not configured"), cacheable: false };
  }
  try {
    const query = new URLSearchParams({
      clientId: config.clientId,
      responseType: "code",
      redirectUri: config.redirectUri,
      type: "code",
      scope: config.scope,
      state: "ninide-capability-probe",
      nonce: "ninide-capability-probe",
      code_challenge_method: "S256",
      code_challenge: "ninide-capability-probe",
    });
    const response = await fetchCasdoorWithTimeout(`${config.issuer}/api/get-app-login?${query.toString()}`);
    const payload = await response.json().catch(() => null) as { status?: string; msg?: string; data?: CasdoorApplicationLoginInfo } | null;
    if (!response.ok || payload?.status === "error" || !payload?.data) {
      throw new Error(payload?.msg || `Casdoor login capability probe failed (${response.status})`);
    }
    return { capabilities: deriveCasdoorLoginCapabilities(payload.data, config.redirectUri), cacheable: true };
  } catch (error) {
    return { capabilities: casdoorCapabilityError(error instanceof Error ? error.message : String(error)), cacheable: false };
  }
}

export async function exchangeCasdoorAuthorizationCode(flow: PendingFlow, code: string): Promise<TokenResponse> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: flow.config.clientId,
    redirect_uri: flow.config.redirectUri,
    code,
    code_verifier: flow.verifier,
  });
  const secret = process.env.NINIDE_CASDOOR_CLIENT_SECRET;
  if (secret) body.set("client_secret", secret);
  const response = await fetchCasdoorWithTimeout(flow.endpoints.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  const json = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok || !json || typeof json.access_token !== "string") {
    throw new Error(String(json?.error_description ?? json?.error ?? `Casdoor token exchange failed (${response.status})`));
  }
  return {
    accessToken: json.access_token,
    refreshToken: typeof json.refresh_token === "string" ? json.refresh_token : undefined,
    idToken: typeof json.id_token === "string" ? json.id_token : undefined,
    tokenType: typeof json.token_type === "string" ? json.token_type : undefined,
    expiresIn: typeof json.expires_in === "number" ? json.expires_in : undefined,
  };
}

export async function fetchCasdoorUserinfo(endpoint: string, accessToken: string): Promise<Record<string, unknown>> {
  const response = await fetchCasdoorWithTimeout(endpoint, { headers: { authorization: `Bearer ${accessToken}` } });
  if (!response.ok) throw new Error(`Casdoor userinfo failed (${response.status})`);
  const json = await response.json() as Record<string, unknown>;
  if (json.data && typeof json.data === "object") return json.data as Record<string, unknown>;
  return json;
}

export async function validateCasdoorJwtSignature(issuer: string, token: string, endpoints: CasdoorEndpoints): Promise<void> {
  const header = decodeJwtHeader(token);
  if (!header?.alg || !header.kid) throw new Error("ID token is missing signature metadata");
  if (!["RS256", "RS384", "RS512", "ES256", "ES384", "ES512"].includes(header.alg)) {
    throw new Error(`Unsupported ID token signing algorithm: ${header.alg}`);
  }
  const jwksUrl = endpoints.jwks_uri ?? `${issuer}/.well-known/jwks`;
  const response = await fetchCasdoorWithTimeout(jwksUrl);
  if (!response.ok) throw new Error(`Casdoor JWKS request failed (${response.status})`);
  const payload = await response.json() as { keys?: Array<Record<string, unknown>> };
  const jwk = payload.keys?.find((key) => key.kid === header.kid);
  if (!jwk) throw new Error("No matching Casdoor JWKS key found");
  const parts = token.split(".");
  const signature = Buffer.from(parts[2].replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (parts[2].length % 4)) % 4), "base64");
  const hashAlgorithm = ({
    RS256: "RSA-SHA256", RS384: "RSA-SHA384", RS512: "RSA-SHA512",
    ES256: "SHA256", ES384: "SHA384", ES512: "SHA512",
  } as Record<string, string>)[header.alg];
  if (!hashAlgorithm) throw new Error(`Unsupported ID token signing algorithm: ${header.alg}`);
  const verificationSignature = header.alg.startsWith("ES") ? joseEcdsaSignatureToDer(signature) : signature;
  if (!verificationSignature) throw new Error("Invalid ID token ECDSA signature format");
  const verifier = createVerify(hashAlgorithm);
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  if (!verifier.verify({ key: createPublicKey({ key: jwk as never, format: "jwk" }), dsaEncoding: "der" }, verificationSignature)) {
    throw new Error("ID token signature verification failed");
  }
}

export async function resolveCasdoorIdentityFromToken(
  config: Pick<CasdoorAuthConfig, "issuer" | "clientId">,
  endpoints: CasdoorEndpoints,
  token: TokenResponse,
  provider?: string,
  nonce?: string,
  requireIdToken = true,
  trustedIdentity?: CasdoorIdentity | null,
): Promise<CasdoorIdentity> {
  let claims: Record<string, unknown> = {};
  if (token.idToken) {
    const decoded = decodeJwtPayload(token.idToken);
    if (!decoded) throw new Error("Failed to parse Casdoor ID token");
    await validateCasdoorJwtSignature(config.issuer, token.idToken, endpoints);
    const validation = validateIdTokenClaims(decoded, {
      issuer: config.issuer,
      clientId: config.clientId,
      nonce,
    });
    if (!validation.ok) throw new Error(`ID token validation failed: ${validation.reason}`);
    claims = decoded;
  } else if (requireIdToken) {
    throw new Error("Casdoor did not return an ID token");
  }
  const userinfo = endpoints.userinfo_endpoint ? await fetchCasdoorUserinfo(endpoints.userinfo_endpoint, token.accessToken) : {};
  if (!token.idToken && trustedIdentity) {
    claims = {
      sub: trustedIdentity.subject,
      owner: trustedIdentity.owner,
      organization: trustedIdentity.organization,
      organizations: trustedIdentity.organizations,
      roles: trustedIdentity.roles,
      permissions: trustedIdentity.permissions,
      groups: trustedIdentity.groups,
      capabilities: trustedIdentity.capabilities,
      isAdmin: trustedIdentity.isAdmin,
      isForbidden: trustedIdentity.isForbidden,
      isDeleted: trustedIdentity.isDeleted,
    };
  }
  const mergedClaims = trustedIdentity
    ? restrictCasdoorClaimsFromUserinfo(claims, userinfo)
    : token.idToken
      ? mergeCasdoorClaims(claims, userinfo)
      : userinfo;
  const identity = normalizeCasdoorClaims(mergedClaims, provider);
  if (!identity.subject) throw new Error("Casdoor userinfo is missing subject");
  if (identity.isForbidden) throw new Error("Casdoor account has been disabled");
  if (identity.isDeleted) throw new Error("Casdoor account has been deleted");
  return identity;
}

export async function requestWeKnoraExchangeToken(
  token: string | null,
  tenantId: string | undefined,
  weknoraTenantId: string,
  sessionId?: string,
): Promise<WeKnoraExchangeToken> {
  const normalizedWeKnoraTenantId = weknoraTenantId.trim();
  if (!/^\d{1,20}$/.test(normalizedWeKnoraTenantId)) throw new Error("Invalid WeKnora tenant identifier");
  const normalizedSessionId = sessionId?.trim();
  if (normalizedSessionId !== undefined && (normalizedSessionId.length < 1 || normalizedSessionId.length > 200)) {
    throw new Error("Invalid session identifier");
  }
  const endpoint = process.env.NINIDE_WEKNORA_TOKEN_EXCHANGE_URL?.trim();
  if (!token || !tenantId) throw new Error("Sign in and select a Casdoor tenant first");
  if (!endpoint) throw new Error("NinIDE -> WeKnora token exchange URL is not configured");
  const response = await fetchCasdoorWithTimeout(endpoint, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ tenant: tenantId, weknoraTenantId: normalizedWeKnoraTenantId, ...(normalizedSessionId ? { sessionId: normalizedSessionId } : {}) }),
  });
  const payload = await response.json().catch(() => null) as {
    status?: string;
    data?: { access_token?: unknown; token_type?: unknown; expires_in?: unknown; audience?: unknown };
    code?: string;
    message?: string;
  } | null;
  const accessToken = payload?.data?.access_token;
  if (!response.ok || typeof accessToken !== "string" || payload?.data?.token_type !== "Bearer") {
    throw new Error(payload?.message || payload?.code || `WeKnora token exchange failed (${response.status})`);
  }
  return {
    accessToken,
    tokenType: "Bearer",
    expiresIn: typeof payload.data.expires_in === "number" ? payload.data.expires_in : 300,
    audience: typeof payload.data.audience === "string" ? payload.data.audience : "weknora",
    tenantId: normalizedWeKnoraTenantId,
  };
}

export async function refreshWeKnoraToken(current: WeKnoraExchangeToken, sessionId?: string): Promise<WeKnoraExchangeToken> {
  if (!current?.accessToken) throw new Error("Missing current WeKnora exchange token");
  const endpoint = process.env.NINIDE_WEKNORA_TOKEN_EXCHANGE_URL?.trim();
  if (!endpoint) throw new Error("NinIDE -> WeKnora token exchange URL is not configured");
  const refreshUrl = endpoint.replace(/\/?$/, "") + "/refresh";
  const response = await fetchCasdoorWithTimeout(refreshUrl, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json", authorization: `Bearer ${current.accessToken}` },
    body: JSON.stringify(sessionId?.trim() ? { sessionId: sessionId.trim().slice(0, 200) } : {}),
  });
  const payload = await response.json().catch(() => null) as {
    status?: string;
    data?: { access_token?: unknown; token_type?: unknown; expires_in?: unknown; audience?: unknown };
    code?: string;
    message?: string;
  } | null;
  const accessToken = payload?.data?.access_token;
  if (!response.ok || typeof accessToken !== "string" || payload?.data?.token_type !== "Bearer") {
    throw new Error(payload?.message || payload?.code || `WeKnora token refresh failed (${response.status})`);
  }
  return {
    accessToken,
    tokenType: "Bearer",
    expiresIn: typeof payload.data.expires_in === "number" ? payload.data.expires_in : 300,
    audience: typeof payload.data.audience === "string" ? payload.data.audience : "weknora",
    tenantId: current.tenantId,
  };
}
