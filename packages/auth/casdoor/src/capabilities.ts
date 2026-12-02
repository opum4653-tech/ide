/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface CasdoorApplicationProvider {
  name?: string;
  canSignIn?: boolean;
  provider?: {
    name?: string;
    category?: string;
    type?: string;
    clientId?: string;
    clientSecret?: string;
    clientId2?: string;
    clientSecret2?: string;
    accessKey?: string;
    accessKeySecret?: string;
    signName?: string;
    templateCode?: string;
    appId?: string;
    endpoint?: string;
    content?: string;
  };
}

export interface CasdoorSigninMethod {
  name?: string;
  rule?: string;
}

export interface CasdoorApplicationLoginInfo {
  enableCodeSignin?: boolean;
  signinMethods?: CasdoorSigninMethod[];
  providers?: CasdoorApplicationProvider[];
  scopes?: string[];
  redirectUris?: string[];
}

export interface CasdoorLoginCapabilities {
  status: "available" | "misconfigured" | "error";
  enterprise: { enabled: boolean; reason?: string };
  sms: { enabled: boolean; reason?: string };
  wechat: { enabled: boolean; providerHint?: string; reason?: string };
  scopes: string[];
  checkedAt: number;
  error?: string;
}

const REQUIRED_ENTERPRISE_SCOPES = ["openid", "profile", "email", "phone", "offline_access"] as const;

function enabledSigninMethod(methods: CasdoorSigninMethod[] | undefined, name: string): boolean {
  return methods?.some((method) => method.name === name && method.rule !== "None" && method.rule !== "Hide password") ?? false;
}

function hasProviderConfiguration(provider: CasdoorApplicationProvider["provider"] | undefined): boolean {
  if (!provider || !provider.type || ["Default", "Mock SMS"].includes(provider.type)) return false;
  return [
    provider.clientId,
    provider.clientSecret,
    provider.clientId2,
    provider.clientSecret2,
    provider.accessKey,
    provider.accessKeySecret,
    provider.signName,
    provider.templateCode,
    provider.appId,
    provider.endpoint,
    provider.content,
  ].some((value) => typeof value === "string" && value.trim().length > 0);
}

export function deriveCasdoorLoginCapabilities(
  info: CasdoorApplicationLoginInfo,
  redirectUriOrNow: string | number = "",
  now = typeof redirectUriOrNow === "number" ? redirectUriOrNow : Date.now(),
): CasdoorLoginCapabilities {
  const redirectUri = typeof redirectUriOrNow === "string" ? redirectUriOrNow : "";
  const registeredRedirect = Array.isArray(info.redirectUris)
    && info.redirectUris.some((value) => typeof value === "string" && value.trim() === redirectUri.trim());
  const redirectConfigured = !redirectUri.trim() || registeredRedirect;
  const scopes = Array.isArray(info.scopes) ? info.scopes.filter((scope): scope is string => typeof scope === "string" && scope.trim().length > 0) : [];
  const normalizedScopes = new Set(scopes.map((scope) => scope.trim().toLowerCase()));
  const scopesConfigured = !Array.isArray(info.scopes) || REQUIRED_ENTERPRISE_SCOPES.every((scope) => normalizedScopes.has(scope));
  const missingScopes = REQUIRED_ENTERPRISE_SCOPES.filter((scope) => !normalizedScopes.has(scope));
  const enterpriseReason = !redirectConfigured
    ? `Casdoor application has not registered callback URI ${redirectUri || "casdoor://localhost/callback"}; add the exact URI under Redirect URIs.`
    : !scopesConfigured
      ? `Casdoor application is missing required OIDC scopes (${missingScopes.join(", ")}); enable openid, profile, email, phone, and offline_access.`
      : undefined;
  const smsMethodEnabled = enabledSigninMethod(info.signinMethods, "Verification code");
  const smsProvider = info.providers?.find((item) => item.canSignIn === true && item.provider?.category === "SMS");
  const smsEnabled = info.enableCodeSignin === true && smsMethodEnabled && Boolean(smsProvider) && hasProviderConfiguration(smsProvider?.provider);
  const smsReason = smsEnabled
    ? undefined
    : info.enableCodeSignin !== true
      ? "Casdoor application has not enabled Verification code; enable SMS verification code under Sign-in methods."
      : !smsMethodEnabled
        ? "Casdoor application does not have an active Verification code sign-in rule."
        : "Casdoor application is not bound to a real SMS Provider; configure an SMS gateway and attach it to the application.";
  const wechatProvider = info.providers?.find((item) => item.canSignIn === true && item.provider?.category === "OAuth" && item.provider.type === "WeChat");
  const wechatCredentialsReady = Boolean(wechatProvider?.provider?.clientId?.trim() && wechatProvider.provider.clientSecret?.trim());
  const wechatEnabled = Boolean(wechatProvider && wechatCredentialsReady);
  const wechatReason = wechatEnabled
    ? undefined
    : !wechatProvider
      ? "Casdoor application is not bound to a sign-in-enabled WeChat OAuth Provider; WeChat and WeCom are not interchangeable."
      : "Casdoor WeChat Provider is missing client ID or client secret.";
  const enterpriseEnabled = redirectConfigured && scopesConfigured;
  return {
    status: enterpriseEnabled || smsEnabled || wechatEnabled ? "available" : "misconfigured",
    enterprise: { enabled: enterpriseEnabled, ...(enterpriseReason ? { reason: enterpriseReason } : {}) },
    sms: { enabled: smsEnabled, ...(smsReason ? { reason: smsReason } : {}) },
    wechat: { enabled: wechatEnabled, ...(wechatProvider?.provider?.name ? { providerHint: wechatProvider.provider.name } : {}), ...(wechatReason ? { reason: wechatReason } : {}) },
    scopes,
    checkedAt: now,
  };
}

export function casdoorCapabilityError(message: string, now = Date.now()): CasdoorLoginCapabilities {
  return {
    status: "error",
    enterprise: { enabled: false, reason: message },
    sms: { enabled: false, reason: message },
    wechat: { enabled: false, reason: message },
    scopes: [],
    checkedAt: now,
    error: message,
  };
}
