 

































export type ScimMeta = {
  resourceType: "User" | "Group";
  created: string;
  lastModified: string;
  location?: string;
  version?: string;
};

export interface ScimUser {
  schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"];
  id: string;
  externalId?: string;
  userName: string;
  name?: { givenName?: string; familyName?: string; formatted?: string };
  displayName?: string;
  emails?: { value: string; type?: "work" | "home" | "other"; primary?: boolean }[];
  phoneNumbers?: { value: string; type?: "work" | "home" | "mobile" }[];
  active?: boolean;
   
  "urn:ninide:schemas:extension:2.0:User"?: {
    tenantId?: string;
    organization?: string;
    roles?: string[];
    capabilities?: string[];
    plan?: string;
  };
  meta: ScimMeta;
}

export interface ScimGroup {
  schemas: ["urn:ietf:params:scim:schemas:core:2.0:Group"];
  id: string;
  displayName: string;
  members?: { value: string; display?: string }[];
  meta: ScimMeta;
}

export interface ScimListResponse<T> {
  schemas: ["urn:ietf:params:scim:api:messages:2.0:ListResponse"];
  totalResults: number;
  Resources: T[];
  startIndex?: number;
  itemsPerPage?: number;
}

export interface ScimPatchOperation {
  op: "add" | "remove" | "replace";
  path?: string;
  value?: unknown;
}

 
export function normalizeUserName(input: string): string {
  const trimmed = input.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    throw new Error(`SCIM userName 必须是合法邮箱: ${input}`);
  }
  return trimmed;
}

 
export function scimLocationUrl(baseUrl: string, resourceType: "Users" | "Groups", id: string): string {
  const base = baseUrl.replace(/\/+$/, "");
  return `${base}/scim/v2/${resourceType}/${encodeURIComponent(id)}`;
}

 
export function scimPaginate<T>(items: T[], startIndex = 1, count = 20): ScimListResponse<T> {
  const safeStart = Math.max(1, startIndex | 0);
  const safeCount = Math.min(1000, Math.max(1, count | 0));
  const start = safeStart - 1;
  const slice = items.slice(start, start + safeCount);
  return {
    schemas: ["urn:ietf:params:scim:api:messages:2.0:ListResponse"],
    totalResults: items.length,
    Resources: slice,
    startIndex: safeStart,
    itemsPerPage: slice.length,
  };
}

 





export function matchesScimFilter(user: ScimUser, filter: string | undefined): boolean {
  if (!filter) return true;
  const trimmed = filter.trim();
  if (!trimmed) return true;

  const conditions = splitTopLevelAnd(trimmed);
  for (const cond of conditions) {
    const m = cond.match(/^(\w+(?:\.\w+)*)\s+eq\s+(.+)$/);
    if (!m) throw new Error(`SCIM filter 仅支持 eq + and，收到: ${cond}`);
    const [, path, rawValue] = m!;
    const value = parseScimValue(rawValue!.trim());
    const actual = resolvePath(user as unknown as Record<string, unknown>, path!);
    if (actual !== value) return false;
  }
  return true;
}

function splitTopLevelAnd(expr: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < expr.length; i++) {
    const c = expr[i];
    if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (depth === 0 && expr.slice(i, i + 5).toLowerCase() === " and ") {
      out.push(expr.slice(start, i));
      start = i + 5;
      i += 4;
    }
  }
  out.push(expr.slice(start));
  return out.filter((s) => s.trim().length > 0);
}

function parseScimValue(raw: string): string | number | boolean {
  if (raw === "true") return true;
  if (raw === "false") return false;
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  if (raw.startsWith('"') && raw.endsWith('"')) return raw.slice(1, -1);
  return raw;
}

function resolvePath(obj: Record<string, unknown>, path: string): unknown {
  const parts = path.split(".");
  let cur: unknown = obj;
  for (const p of parts) {
    if (cur && typeof cur === "object") cur = (cur as Record<string, unknown>)[p];
    else return undefined;
  }
  return cur;
}

 
export function applyPatchOperations<T extends object>(base: T, ops: ScimPatchOperation[]): T {
  const out = JSON.parse(JSON.stringify(base)) as T;
  for (const op of ops) {
    if (!op.path) {
       
      Object.assign(out as Record<string, unknown>, op.value as Record<string, unknown>);
      continue;
    }
    const parts = op.path.split(".");
    let cur: Record<string, unknown> = out as Record<string, unknown>;
    for (let i = 0; i < parts.length - 1; i++) {
      const k = parts[i]!;
      if (!(k in cur)) cur[k] = {};
      cur = cur[k] as Record<string, unknown>;
    }
    const last = parts[parts.length - 1]!;
    switch (op.op) {
      case "add":
      case "replace":
        cur[last] = op.value;
        break;
      case "remove":
        if (Array.isArray(cur[last])) {
          const arr = cur[last] as unknown[];
          if (Array.isArray(op.value)) {
            for (const v of op.value) {
              const idx = arr.findIndex((x) => JSON.stringify(x) === JSON.stringify(v));
            if (idx >= 0) arr.splice(idx, 1);
            }
          }
        } else {
          delete cur[last];
        }
        break;
    }
  }
  return out;
}

 
export interface ScimServiceProviderConfig {
  schemas: string[];
  documentationUri?: string;
  patch: { supported: boolean };
  bulk: { supported: boolean; maxOperations: number; maxPayloadSize: number };
  filter: { supported: boolean; maxResults: number };
  changePassword: { supported: boolean };
  sort: { supported: boolean };
  etag: { supported: boolean };
  authenticationSchemes: unknown[];
  meta: { location: string; resourceType: string };
}

export function serviceProviderConfig(baseUrl: string): ScimServiceProviderConfig {
  return {
    schemas: ["urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"],
    documentationUri: "https://docs.newapi.pro/zh/docs (NinIDE 企业版)",
    patch: { supported: true },
    bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
    filter: { supported: true, maxResults: 1000 },
    changePassword: { supported: false },
    sort: { supported: true },
    etag: { supported: false },
    authenticationSchemes: [
      {
        type: "oauthbearertoken",
        name: "OAuth Bearer Token",
        description: "Authentication scheme using the OAuth 2.0 Bearer Token",
        specUri: "https://tools.ietf.org/html/rfc6750",
      },
    ],
    meta: {
      resourceType: "ServiceProviderConfig",
      location: `${baseUrl.replace(/\/+$/, "")}/scim/v2/ServiceProviderConfig`,
    },
  };
}
