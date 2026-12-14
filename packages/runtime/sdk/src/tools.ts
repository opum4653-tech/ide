/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *
 *  Tool schema summary injection & malformed argument healing adapted from OpenHands SDK (MIT License).
 *--------------------------------------------------------------------------------------------*/

export type JsonObjectSchema = {
  type?: string;
  properties?: Record<string, Record<string, unknown>>;
  required?: string[];
  [key: string]: unknown;
};

const SUMMARY_PROPERTY_SCHEMA = Object.freeze({
  type: "string",
  description:
    "Concise summary (~10 words) describing what this specific action does (key operation and target).",
});

const TRAILING_XML_FRAGMENT_RE = /\s*<\/(?:parameter|invoke|arg_value|arg|function_calls)>\s*$/i;

/**
 * Clones a JSON object tool parameter schema and exposes an optional `summary` field
 * unless the tool's own schema already declares `summary` (e.g., ticket/issue tools).
 */
export function withOptionalSummarySchema<T extends JsonObjectSchema>(schema: T): T {
  if (!schema || typeof schema !== "object") return schema;
  const props = schema.properties;
  if (!props || typeof props !== "object") return schema;
  if ("summary" in props) return schema;
  return {
    ...schema,
    properties: {
      ...props,
      summary: { ...SUMMARY_PROPERTY_SCHEMA },
    },
  };
}

/**
 * Returns true if the tool's original parameter schema explicitly declares `summary`.
 */
export function hasOwnSummaryProperty(schema: JsonObjectSchema | undefined): boolean {
  return Boolean(schema?.properties && Object.prototype.hasOwnProperty.call(schema.properties, "summary"));
}

/**
 * Strips accidental trailing punctuation, XML fragments, or parenthesized stubs from model-emitted tool names.
 */
export function extractToolNameBase(rawName: string): string {
  const trimmed = (rawName ?? "").trim();
  if (!trimmed) return "";
  return trimmed
    .replace(/<\/?invoke[^>]*>/gi, "")
    .replace(/[:(].*$/, "")
    .trim();
}

/**
 * Escapes raw unescaped control characters inside JSON string literals before JSON.parse.
 */
export function sanitizeJsonControlChars(raw: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    if (escaped) {
      out += ch;
      escaped = false;
      continue;
    }
    if (ch === "\\" && inString) {
      out += ch;
      escaped = true;
      continue;
    }
    if (ch === "\"") {
      out += ch;
      inString = !inString;
      continue;
    }
    if (inString) {
      const code = ch.charCodeAt(0);
      if (ch === "\n") { out += "\\n"; continue; }
      if (ch === "\r") { out += "\\r"; continue; }
      if (ch === "\t") { out += "\\t"; continue; }
      if (code < 0x20) {
        out += `\\u${code.toString(16).padStart(4, "0")}`;
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function stripTrailingXmlNoise(value: string): string {
  let next = value;
  let prev = "";
  while (next !== prev) {
    prev = next;
    next = next.replace(TRAILING_XML_FRAGMENT_RE, "");
  }
  return next;
}

function resolveSchemaTypes(propSchema: Record<string, unknown> | undefined): Set<string> {
  const types = new Set<string>();
  if (!propSchema) return types;
  if (typeof propSchema.type === "string") {
    types.add(propSchema.type.toLowerCase());
  } else if (Array.isArray(propSchema.type)) {
    for (const entry of propSchema.type) {
      if (typeof entry === "string") types.add(entry.toLowerCase());
    }
  }
  for (const composite of ["anyOf", "oneOf"] as const) {
    const branches = propSchema[composite];
    if (Array.isArray(branches)) {
      for (const branch of branches) {
        if (branch && typeof branch === "object") {
          for (const t of resolveSchemaTypes(branch as Record<string, unknown>)) {
            types.add(t);
          }
        }
      }
    }
  }
  return types;
}

function tryParseJsonString(raw: string): { ok: true; value: unknown } | { ok: false } {
  const trimmed = stripTrailingXmlNoise(raw).trim();
  if (!trimmed) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(sanitizeJsonControlChars(trimmed)) };
  } catch {
    return { ok: false };
  }
}

function healValueForSchema(value: unknown, propSchema: Record<string, unknown> | undefined): unknown {
  if (value === null || value === undefined) return value;
  const expectedTypes = resolveSchemaTypes(propSchema);

  if (typeof value === "string") {
    const cleaned = stripTrailingXmlNoise(value);
    if (expectedTypes.has("boolean")) {
      const lower = cleaned.trim().toLowerCase();
      if (lower === "true") return true;
      if (lower === "false") return false;
    }
    if (expectedTypes.has("number") || expectedTypes.has("integer")) {
      const trimmed = cleaned.trim();
      if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
        const parsedNum = Number(trimmed);
        if (Number.isFinite(parsedNum)) return parsedNum;
      }
    }
    if ((expectedTypes.has("array") || expectedTypes.has("object")) && !expectedTypes.has("string")) {
      const parsed = tryParseJsonString(cleaned);
      if (parsed.ok) {
        if (expectedTypes.has("array") && Array.isArray(parsed.value)) {
          return healValueForSchema(parsed.value, propSchema);
        }
        if (expectedTypes.has("object") && parsed.value && typeof parsed.value === "object" && !Array.isArray(parsed.value)) {
          return healValueForSchema(parsed.value, propSchema);
        }
      }
    }
    return cleaned;
  }

  if (Array.isArray(value)) {
    if (expectedTypes.has("string") && !expectedTypes.has("array")) {
      return value.map((item) => (typeof item === "string" ? stripTrailingXmlNoise(item) : String(item ?? ""))).join("\n");
    }
    const itemSchema = propSchema?.items && typeof propSchema.items === "object" && !Array.isArray(propSchema.items)
      ? (propSchema.items as Record<string, unknown>)
      : undefined;
    return value.map((item) => healValueForSchema(item, itemSchema));
  }

  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const subProps = propSchema?.properties && typeof propSchema.properties === "object"
      ? (propSchema.properties as Record<string, Record<string, unknown>>)
      : undefined;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(record)) {
      out[k] = healValueForSchema(v, subProps?.[k]);
    }
    return out;
  }

  return value;
}

/**
 * Normalizes malformed model tool-call arguments against a JSON object parameter schema:
 * parses stringified JSON arrays/objects, coerces scalar types, collapses chunked string arrays
 * when the schema expects `string`, and strips trailing XML markup fragments.
 */
export function normalizeToolArgumentsAgainstSchema(
  rawArgs: Record<string, unknown>,
  schema: JsonObjectSchema | undefined,
): Record<string, unknown> {
  if (!rawArgs || typeof rawArgs !== "object" || Array.isArray(rawArgs)) {
    return {};
  }
  const properties = schema?.properties;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rawArgs)) {
    const propSchema = properties && typeof properties === "object" ? properties[key] : undefined;
    out[key] = healValueForSchema(value, propSchema);
  }
  return out;
}

/**
 * Extracts and removes the injected meta `summary` field from `args` (mutating `args` in place when
 * `ownSummaryParam` is false), returning either the LLM-supplied concise summary or a clean fallback.
 */
export function extractActionSummary(
  toolName: string,
  args: Record<string, unknown>,
  ownSummaryParam = false,
): { summary: string; fromModel: boolean } {
  const rawSummary = ownSummaryParam ? args.summary : args.summary;
  if (!ownSummaryParam && Object.prototype.hasOwnProperty.call(args, "summary")) {
    delete args.summary;
  }
  if (typeof rawSummary === "string" && rawSummary.trim().length > 0) {
    return {
      summary: rawSummary.replace(/\s+/g, " ").trim().slice(0, 140),
      fromModel: true,
    };
  }
  return {
    summary: buildDefaultActionSummary(toolName, args),
    fromModel: false,
  };
}

function buildDefaultActionSummary(toolName: string, args: Record<string, unknown>): string {
  const target =
    args.path ?? args.file_path ?? args.target_file ?? args.url ?? args.pattern ?? args.query ?? args.command;
  if (typeof target === "string" && target.trim()) {
    const clean = target.replace(/\s+/g, " ").trim();
    const short = clean.length > 72 ? `${clean.slice(0, 69)}...` : clean;
    const offset = typeof args.offset === "number" ? args.offset : undefined;
    const limit = typeof args.limit === "number" ? args.limit : undefined;
    if (offset !== undefined && offset >= 1) {
      const end = limit !== undefined && limit > 0 ? offset + limit - 1 : undefined;
      return `${toolName}: ${short} ${end ? `#L${offset}-${end}` : `#L${offset}`}`;
    }
    return `${toolName}: ${short}`;
  }
  return toolName;
}
