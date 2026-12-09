/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SearchIntent } from "./types";

const STOP_WORDS = new Set([
  "the", "a", "an", "is", "are", "was", "were", "be", "been", "to", "of", "in", "on", "at", "for",
  "with", "by", "from", "where", "how", "what", "which", "when", "who", "does", "do", "did",
  "find", "locate", "search", "show", "get", "trace", "understand", "all", "this", "that",
  "code", "file", "files", "module", "part", "app", "application", "responsible", "used",
]);

const CONCEPT_SYNONYMS: Readonly<Record<string, readonly string[]>> = {
  model: ["model", "routing", "resolveRoleModel", "modelPolicy", "modelRuntime", "presets", "provider", "selector", "activeModel", "defaultModel"],
  selection: ["select", "selector", "resolve", "routing", "policy", "choice", "choose"],
  decides: ["decide", "resolve", "routing", "policy", "select", "choose"],
  auth: ["auth", "authentication", "login", "oidc", "casdoor", "token", "verify", "authorize", "session"],
  authentication: ["auth", "authenticate", "login", "oidc", "casdoor", "token", "verify", "credential"],
  validated: ["validate", "verify", "check", "assert", "guard", "permission"],
  credit: ["credit", "credits", "billing", "reserve", "reserveCredits", "settlement", "quota"],
  credits: ["credit", "credits", "billing", "reserve", "reserveCredits", "settlement", "quota"],
  reservation: ["reserve", "reserveCredits", "billing", "lock", "lease"],
  session: ["session", "thread", "restore", "sessionStore", "sessionRebind", "pendingRestore", "history"],
  recovery: ["recover", "restore", "recovery", "pendingRestore", "fallback", "retry", "repair"],
  restoration: ["restore", "restoration", "bounds", "windowState", "rebind"],
  window: ["window", "BrowserWindow", "bounds", "windowState", "maximize", "titleBar"],
  config: ["config", "configuration", "settings", "options", "presets", "env", "runtimeConfig"],
  configuration: ["config", "configuration", "settings", "options", "presets", "schema"],
  provider: ["provider", "providers", "adapter", "modelRuntime", "failover", "presets"],
  providers: ["provider", "providers", "adapter", "modelRuntime", "failover", "presets"],
  error: ["error", "exception", "throw", "catch", "fail", "failure", "stack", "diagnostic"],
  search: ["search", "grep", "find", "trigram", "index", "query", "recall", "ripgrep"],
  cancel: ["cancel", "cancellation", "abort", "AbortController", "AbortSignal", "stop"],
  cancellation: ["cancel", "abort", "AbortSignal", "stop"],
  login: ["login", "auth", "signin", "oidc", "casdoor", "session"],
  cache: ["cache", "lru", "ttl", "invalidate", "evict", "memo"],
  ipc: ["ipc", "channel", "ProxyChannel", "registerIpcChannel", "handle", "invoke", "preload"],
  database: ["sqlite", "database", "db", "migration", "store", "query"],
  permission: ["permission", "permissions", "guard", "scope", "workbenchScope", "allow", "policy"],
  tool: ["tool", "tools", "registerGuardedTool", "toolSafety", "catalog", "router"],
};

export interface ClassifiedQuery {
  intent: SearchIntent;
  exactIdentifiers: string[];
  fileHints: string[];
  routeHints: string[];
  expandedTerms: string[];
  literalPatterns: string[];
  wantsTests: boolean;
}

export function extractIdentifierTokens(text: string): string[] {
  const matches = text.match(/\b[A-Za-z_][A-Za-z0-9_]{2,}\b/g) ?? [];
  return [...new Set(matches)].filter((t) => !STOP_WORDS.has(t.toLowerCase()));
}

export function classifySearchIntent(rawQuery: string, explicitPattern?: string): ClassifiedQuery {
  const query = rawQuery.trim();
  const lower = query.toLowerCase();

  const fileHints = [...new Set(query.match(/[A-Za-z0-9_./-]+\.[A-Za-z0-9]{1,8}/g) ?? [])];
  const routeHints = [...new Set(query.match(/\/(?:api|v\d+)\/[A-Za-z0-9_:/{}.-]+/g) ?? [])];
  const backtickTerms = [...new Set([...query.matchAll(/`([^`]{2,80})`/g)].map((m) => m[1]!.trim()))];

  const camelOrSnake = (query.match(/\b(?:[a-z]+[A-Z][A-Za-z0-9]*|[A-Z][a-z0-9]+[A-Z][A-Za-z0-9]*|[a-z0-9]+_[a-z0-9_]+)\b/g) ?? []);
  const exactIdentifiers = [...new Set([...backtickTerms, ...camelOrSnake])];

  const wantsTests = /\b(?:test|tests|spec|vitest|playwright|fixture)\b/i.test(lower);

  let intent: SearchIntent = "natural_language";

  if (explicitPattern?.trim()) {
    intent = "exact_text";
  } else if (/\b(?:depend(?:s|ency|encies)?|import(?:s|ed|ing)?|used by)\b/i.test(lower)) {
    intent = "dependency_investigation";
  } else if (/\b(?:affect(?:ed)?|impact|break(?:s)?|changing this|blast radius)\b/i.test(lower)) {
    intent = "change_impact";
  } else if (/\b(?:caller|callers|called|reference|references|usages|where is .* used|invoked)\b/i.test(lower)) {
    intent = "reference_discovery";
  } else if (/\b(?:defined|definition|declaration|declared|signature of)\b/i.test(lower) || /^(?:def|class|fn|function|interface|type)\s+/i.test(lower)) {
    intent = "function_definition";
  } else if (/\b(?:error|exception|stack|crash|throws|fails|originate|originates)\b/i.test(lower) || /Error:|SIGSEGV|ENOENT/.test(query)) {
    intent = "error_investigation";
  } else if (routeHints.length > 0 || /\b(?:api|endpoint|route|ipc|channel|request flow|trace .* api)\b/i.test(lower)) {
    intent = "api_tracing";
  } else if (/\b(?:config|configured|configuration|setting|settings|env|flag|option)\b/i.test(lower)) {
    intent = "config_discovery";
  } else if (fileHints.length > 0 || /\b(?:which file|find .* file|main .* manager|entry ?point|filename|path)\b/i.test(lower)) {
    intent = "file_discovery";
  } else if (/\b(?:architecture|overview|how .* organized|how .* structured|layers)\b/i.test(lower)) {
    intent = "architecture_discovery";
  } else if (/\b(?:how does|how is|feature|workflow|mechanism|lifecycle|work\?)\b/i.test(lower)) {
    intent = "feature_discovery";
  } else if (exactIdentifiers.length > 0 && query.split(/\s+/).length <= 3) {
    intent = "exact_text";
  } else if (/\b(?:where|responsible for|handles|implemented)\b/i.test(lower)) {
    intent = exactIdentifiers.length > 0 ? "function_definition" : "unknown_identifier";
  }

  const literalPatterns = [
    ...new Set([
      ...(explicitPattern?.trim() ? [explicitPattern.trim()] : []),
      ...backtickTerms,
      ...exactIdentifiers,
      ...routeHints,
    ]),
  ];

  // Build expanded adaptive keyword/concept terms (do NOT fragment single exact identifiers into generic syllables)
  const isSingleExactQuery =
    intent === "exact_text" && exactIdentifiers.length > 0 && query.split(/\s+/).length <= 2;

  const rawTokens = isSingleExactQuery
    ? [...exactIdentifiers]
    : extractIdentifierTokens(query)
        .flatMap((tok) => [
          tok,
          ...tok.replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[\s_]+/),
        ])
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 && !STOP_WORDS.has(t.toLowerCase()));

  const expandedSet = new Set<string>(rawTokens);
  for (const tok of rawTokens) {
    const syns = CONCEPT_SYNONYMS[tok.toLowerCase()];
    if (syns) {
      for (const s of syns) expandedSet.add(s);
    }
  }

  const expandedTerms = [...expandedSet].slice(0, 18);

  return {
    intent,
    exactIdentifiers,
    fileHints,
    routeHints,
    expandedTerms,
    literalPatterns,
    wantsTests,
  };
}

/**
 * Generates adaptive follow-up search queries sorted by discriminative specificity.
 */
export function generateAdaptiveQueries(rawQuery: string, classified: ClassifiedQuery): string[] {
  const queries: string[] = [];
  const pushUnique = (q: string) => {
    const clean = q.trim();
    if (clean.length >= 2 && !queries.includes(clean)) {
      queries.push(clean);
    }
  };

  for (const exact of classified.literalPatterns) pushUnique(exact);
  for (const hint of classified.fileHints) pushUnique(hint);

  // Pair top meaningful concept words cleanly for natural language queries
  const nonStop = extractIdentifierTokens(rawQuery).filter((t) => !STOP_WORDS.has(t.toLowerCase()));
  if (nonStop.length >= 2) {
    pushUnique(nonStop.slice(0, 5).join(" "));
  }
  for (const term of classified.expandedTerms) {
    if (queries.length >= 8) break;
    pushUnique(term);
  }
  if (queries.length === 0) pushUnique(rawQuery);
  return queries;
}
