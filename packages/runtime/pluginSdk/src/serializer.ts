/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import {
  NINIDE_PLUGIN_PROTOCOL,
  NINIDE_PLUGIN_SCHEMA,
  type NinIDEPluginTrack,
  type NinIDESerializablePlugin,
  type NinIDESerializedPlugin,
  type NinIDESlotContribution,
  type NinIDESlotMap,
  type NinIDEHarnessDeclaration,
} from "./types";
import { parsePluginManifest, PluginManifestError } from "./manifest";

function detectTracksFromManifest(
  manifest: NinIDESerializablePlugin,
): ReadonlyArray<NinIDEPluginTrack> {
  const tracks: NinIDEPluginTrack[] = [];
  if (manifest.pi) tracks.push("pi");
  if (manifest.ui) tracks.push("ui");
  if (manifest.harness) tracks.push("harness");
  return tracks;
}

export interface ManifestPathResolver {

  resolve(relativePath: string): string;
}

export const identityPathResolver: ManifestPathResolver = {
  resolve(relativePath) {
    return relativePath;
  },
};

function validateFactory(
  pi: NinIDESerializablePlugin["pi"],
  diagnostics: string[],
): void {
  if (!pi) return;
  if (pi.factory) return;
  const handlers = pi.handlers ? Object.keys(pi.handlers).length : 0;
  const tools = pi.tools ? pi.tools.length : 0;
  const commands = pi.commands ? pi.commands.length : 0;
  if (handlers + tools + commands === 0) {
    diagnostics.push(
      "pi track declares no handlers, tools, commands, or factory; the plugin will install nothing.",
    );
  }
}

function buildSlotDescriptor(ui: NinIDESlotMap | undefined): ReadonlyArray<[string, NinIDESlotContribution]> {
  if (!ui) return [];
  return Object.entries(ui).map(([key, contribution]) => [key, contribution] as const);
}

function buildHarnessDescriptor(
  harness: NinIDEHarnessDeclaration | undefined,
): NinIDEHarnessDeclaration | undefined {
  if (!harness) return undefined;
  return {
    ...(harness.contributes ? { contributes: { ...harness.contributes } } : {}),
  };
}

function piTrackToFactory(
  pi: NonNullable<NinIDESerializablePlugin["pi"]>,
  resolver: ManifestPathResolver,
): ExtensionFactory {

  if (typeof pi.factory === "function") {
    return pi.factory;
  }

  return (api: ExtensionAPI) => {
    const handlers = pi.handlers ?? {};
    for (const [event, modulePath] of Object.entries(handlers)) {
      const resolved = resolver.resolve(modulePath);

      attachHandlerStub(api, event, resolved);
    }
    for (const modulePath of pi.tools ?? []) {
      const resolved = resolver.resolve(modulePath);
      attachToolStub(api, resolved);
    }
    for (const modulePath of pi.commands ?? []) {
      const resolved = resolver.resolve(modulePath);
      attachCommandStub(api, resolved);
    }
  };
}

function attachHandlerStub(api: ExtensionAPI, event: string, resolved: string): void {

  if (!KNOWN_PI_EVENTS.has(event)) {
    attachHandlerDiagnostic(event, resolved);
    return;
  }
  const handler = (): void => undefined;
  const onAny = api.on as unknown as (e: string, h: () => void) => void;
  onAny(event, handler);
}

type DiagnosticSink = (entry: string) => void;

let diagnosticSink: DiagnosticSink = (entry) => {
  pendingDiagnostics.push(entry);
};
const pendingDiagnostics: string[] = [];

function attachHandlerDiagnostic(event: string, resolved: string): void {
  diagnosticSink(`unknown event "${event}" declared by handler ${resolved}`);
}

export function setDiagnosticSink(sink: DiagnosticSink): void {
  diagnosticSink = sink;
  pendingDiagnostics.length = 0;
}

export function drainPendingDiagnostics(): string[] {
  const out = pendingDiagnostics.splice(0);
  return out;
}

const KNOWN_PI_EVENTS: ReadonlySet<string> = new Set([
  "project_trust",
  "resources_discover",
  "session_start",
  "session_info_changed",
  "session_before_switch",
  "session_before_fork",
  "session_before_compact",
  "session_compact",
  "session_compact_failed",
  "session_shutdown",
  "session_before_tree",
  "session_tree",
  "context",
  "before_provider_request",
  "before_provider_headers",
  "after_provider_response",
  "before_agent_start",
  "agent_start",
  "agent_end",
  "agent_settled",
  "ui_prompt_start",
  "ui_prompt_end",
  "turn_start",
  "turn_end",
  "message_start",
  "message_update",
  "message_end",
  "tool_execution_start",
  "tool_execution_update",
  "tool_execution_end",
  "model_select",
  "thinking_level_select",
  "tool_call",
  "tool_result",
  "user_bash",
  "input",
]);

function attachToolStub(api: ExtensionAPI, resolved: string): void {
  api.registerTool({
    name: `__sdk_stub__${resolved.replace(/[^A-Za-z0-9]/g, "_")}`,
    label: "SDK stub",
    description: `SDK stub for ${resolved}; replace with a real ToolDefinition at load time.`,
    parameters: { type: "object", properties: {} },
    execute: async () => ({
      content: [{ type: "text", text: "stub" }],
      details: { source: "sdk-stub", path: resolved },
    }),
  });
}

function attachCommandStub(api: ExtensionAPI, resolved: string): void {
  api.registerCommand(`__sdk_stub__${resolved.replace(/[^A-Za-z0-9]/g, "_")}`, {
    description: `SDK stub command for ${resolved}`,
    handler: async () => undefined,
  });
}

/**
 * Serialize a manifest into a real PI ExtensionFactory descriptor.
 *
 * @param manifest The parsed manifest from `parsePluginManifest` or `parsePluginPackageJson`.
 * @param manifestPath Absolute path to the source manifest (used in diagnostics).
 * @param resolver Optional path resolver; defaults to `identityPathResolver`.
 */
export function manifestToExtensionFactory(
  manifest: NinIDESerializablePlugin,
  manifestPath: string,
  resolver: ManifestPathResolver = identityPathResolver,
): NinIDESerializedPlugin {
  const diagnostics: string[] = [];
  const tracks: NinIDEPluginTrack[] = [];

  if (!manifest.name || !manifest.version) {
    throw new PluginManifestError(manifestPath, [
      "manifest must declare name and version before serialization",
    ]);
  }

  const detected = detectTracksFromManifest(manifest);
  for (const t of detected) tracks.push(t as NinIDEPluginTrack);

  validateFactory(manifest.pi, diagnostics);

  const factory = manifest.pi ? piTrackToFactory(manifest.pi, resolver) : async () => undefined;
  const slots = buildSlotDescriptor(manifest.ui);
  const harnessDescriptor = buildHarnessDescriptor(manifest.harness);

  if (slots.length > 0 && !tracks.includes("ui")) tracks.push("ui");
  if (harnessDescriptor && !tracks.includes("harness")) tracks.push("harness");

  return Object.freeze({
    name: manifest.name,
    version: manifest.version,
    manifestPath,
    tracks: Object.freeze(tracks) as ReadonlyArray<NinIDEPluginTrack>,
    factory,
    diagnostics: Object.freeze(diagnostics) as ReadonlyArray<string>,
  });
}

export function serializePluginManifest(
  raw: unknown,
  manifestPath: string,
  resolver: ManifestPathResolver = identityPathResolver,
): NinIDESerializedPlugin {
  const manifest = parsePluginManifest(raw, manifestPath);
  return manifestToExtensionFactory(manifest, manifestPath, resolver);
}

export function isSerializedPlugin(
  value: unknown,
): value is NinIDESerializedPlugin {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    candidate["schema"] === NINIDE_PLUGIN_SCHEMA ||
    (typeof candidate["factory"] === "function" &&
      typeof candidate["name"] === "string" &&
      typeof candidate["version"] === "string" &&
      Array.isArray(candidate["tracks"]))
  );
}

export const SERIALIZER_SCHEMA = NINIDE_PLUGIN_SCHEMA;
export const SERIALIZER_PROTOCOL = NINIDE_PLUGIN_PROTOCOL;
