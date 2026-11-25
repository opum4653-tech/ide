 




























export interface SamlConfig {
   
  spEntityId: string;
   
  idpSsoUrl: string;
   
  audience?: string;
   
  acsUrl: string;
   
  signAlgorithm?: "rsa-sha1" | "rsa-sha256";
   
  signingCert?: string;
}

export interface SamlAuthnRequest {
   
  redirectUrl: string;
   
  id: string;
   
  issueInstant: string;
}

 



export function buildAuthnRequest(cfg: SamlConfig, options: { forceAuthn?: boolean; nameIdFormat?: string } = {}): SamlAuthnRequest {
  const id = `_${randomId()}`;
  const issueInstant = new Date().toISOString();
  const forceAuthn = options.forceAuthn ? "true" : "false";
  const nameIdFormat = options.nameIdFormat ?? "urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress";

  const xml = `<samlp:AuthnRequest xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="${id}" Version="2.0" IssueInstant="${issueInstant}" Destination="${escapeXml(cfg.idpSsoUrl)}" ProtocolBinding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" AssertionConsumerServiceURL="${escapeXml(cfg.acsUrl)}" ForceAuthn="${forceAuthn}"><saml:Issuer>${escapeXml(cfg.spEntityId)}</saml:Issuer><samlp:NameIDPolicy Format="${escapeXml(nameIdFormat)}" AllowCreate="true"/></samlp:AuthnRequest>`;

  const deflated = deflateRaw(xml);
  const encoded = base64UrlEncode(new Uint8Array(deflated));
  const url = new URL(cfg.idpSsoUrl);
  url.searchParams.set("SAMLRequest", encoded);
  if (cfg.audience) url.searchParams.set("RelayState", cfg.audience);

  return { redirectUrl: url.toString(), id, issueInstant };
}

export interface SamlAssertion {
   
  nameId: string;
   
  nameIdFormat: string;
   
  issueInstant: string;
   
  notOnOrAfter: string;
   
  attributes: Record<string, string[]>;
   
  sessionIndex?: string;
   
  issuer: string;
   
  audiences: string[];
}

export interface SamlParseResult {
  assertion: SamlAssertion;
   
  responseId: string;
   
  inResponseTo?: string;
}

 





export function parseSamlResponse(cfg: SamlConfig, samlResponseBase64: string): SamlParseResult {
  const xml = new TextDecoder().decode(base64Decode(samlResponseBase64));
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const parseError = doc.querySelector("parsererror");
  if (parseError) throw new Error(`SAML Response XML 解析失败: ${parseError.textContent}`);

  const issuer = doc.querySelector("Issuer")?.textContent?.trim() ?? "";
  const responseId = doc.querySelector("Response")?.getAttribute("ID") ?? "";
  const inResponseTo = doc.querySelector("Response")?.getAttribute("InResponseTo") ?? undefined;

  const subject = doc.querySelector("Subject")?.querySelector("NameID");
  const nameId = subject?.textContent?.trim() ?? "";
  const nameIdFormat = subject?.getAttribute("Format") ?? "";

  const conditions = doc.querySelector("Conditions");
  const notOnOrAfter = conditions?.getAttribute("NotOnOrAfter") ?? "";
  const audienceNodes = Array.from(doc.querySelectorAll("AudienceRestriction > Audience"));
  const audiences = audienceNodes.map((n) => n.textContent?.trim() ?? "").filter(Boolean);

  const issueInstant = doc.querySelector("Assertion")?.getAttribute("IssueInstant") ?? "";
  const sessionIndex = doc.querySelector("AuthnStatement")?.getAttribute("SessionIndex") ?? undefined;

   
  const attributes: Record<string, string[]> = {};
  for (const attr of Array.from(doc.querySelectorAll("Attribute"))) {
    const name = attr.getAttribute("Name") ?? attr.getAttribute("FriendlyName") ?? "";
    if (!name) continue;
    const values = Array.from(attr.querySelectorAll("AttributeValue")).map((v) => v.textContent?.trim() ?? "");
    if (values.length > 0) attributes[name] = values;
  }

   
  if (cfg.audience && !audiences.includes(cfg.audience) && !audiences.includes(cfg.spEntityId) && !audiences.includes(cfg.acsUrl)) {
    throw new Error(`SAML audience mismatch: expected ${cfg.audience}, got [${audiences.join(", ")}]`);
  }

   
  if (notOnOrAfter) {
    const expiry = new Date(notOnOrAfter);
    if (expiry.getTime() <= Date.now()) {
      throw new Error(`SAML assertion 已过期: notOnOrAfter=${notOnOrAfter}`);
    }
  }

  return {
    assertion: {
      nameId,
      nameIdFormat,
      issueInstant,
      notOnOrAfter,
      attributes,
      ...(sessionIndex ? { sessionIndex } : {}),
      issuer,
      audiences,
    },
    responseId,
    ...(inResponseTo ? { inResponseTo } : {}),
  };
}

 
export function buildLogoutRequest(cfg: SamlConfig, options: { nameId: string; sessionIndex?: string }): string {
  const id = `_${randomId()}`;
  const issueInstant = new Date().toISOString();
  const xml = `<samlp:LogoutRequest xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="${id}" Version="2.0" IssueInstant="${issueInstant}"><saml:Issuer>${escapeXml(cfg.spEntityId)}</saml:Issuer><saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">${escapeXml(options.nameId)}</saml:NameID>${options.sessionIndex ? `<samlp:SessionIndex>${escapeXml(options.sessionIndex)}</samlp:SessionIndex>` : ""}</samlp:LogoutRequest>`;
  const deflated = deflateRaw(xml);
  const encoded = base64UrlEncode(new Uint8Array(deflated));
  const url = new URL(cfg.idpSsoUrl);
  url.searchParams.set("SAMLRequest", encoded);
  return url.toString();
}

 

function randomId(): string {
   
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64Decode(s: string): Uint8Array {
  let normalized = s.replace(/-/g, "+").replace(/_/g, "/");
  while (normalized.length % 4) normalized += "=";
  const binary = atob(normalized);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

 



function deflateRaw(input: string): Uint8Array {
   
   
  if (typeof process !== "undefined" && process.versions?.node) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { deflateRawSync } = require("node:zlib");
    return deflateRawSync(Buffer.from(input, "utf8"));
  }
  throw new Error("SAML HTTP-Redirect binding 在浏览器环境需使用 async CompressionStream");
}
