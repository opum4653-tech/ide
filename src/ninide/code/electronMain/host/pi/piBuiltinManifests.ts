/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  applyNinIDEPluginManifestPassthrough,
  ninidePluginManifestSchema,
  serializePiTrack,
  validateNinIDEPluginManifest,
  type NinIDEPluginManifest,
  type SerializedPiTrack,
} from "@ninide/plugin-host";

export const BUILTIN_PI_PLUGIN_MANIFESTS: readonly NinIDEPluginManifest[] = [
  {
    schema: ninidePluginManifestSchema,
    id: "ninide-apply-patch",
    packageName: "@ninide/builtin-apply-patch",
    version: "1.0.0",
    description: "Worktree-scoped patch tool that routes through `apply_patch` while trusting only the profile cwd.",
    tracks: [
      {
        kind: "pi",
        inline: "ninide-apply-patch",
        config: {
          schema: "ninide.apply-patch.v1",
          defaults: { dryRun: false },
        },
      },
    ],
  },
  {
    schema: ninidePluginManifestSchema,
    id: "ninide-pi-observability",
    packageName: "@ninide/builtin-pi-observability",
    version: "1.0.0",
    description: "Forward every native Pi event the harness exposes into the plugin/event channel for the renderer.",
    tracks: [
      {
        kind: "pi",
        inline: "ninide-pi-observability",
        config: {
          schema: "ninide.pi-observability.v1",
          defaults: { toolEvents: true },
        },
      },
    ],
  },
  {
    schema: ninidePluginManifestSchema,
    id: "ninide-pi-context-status",
    packageName: "@ninide/builtin-pi-context-status",
    version: "1.0.0",
    description: "Surface `context` / `turn_end` / `session_compact` snapshots to the renderer-side context panel.",
    tracks: [{ kind: "pi", inline: "ninide-pi-context-status" }],
  },
  {
    schema: ninidePluginManifestSchema,
    id: "ninide-pi-context-guard",
    packageName: "@ninide/builtin-pi-context-guard",
    version: "1.0.0",
    description: "Reuse pi SDK `shouldCompact` to trigger `session_compact` when the context window crosses the configured threshold.",
    tracks: [
      {
        kind: "pi",
        inline: "ninide-pi-context-guard",
        config: {
          schema: "ninide.pi-context-guard.v1",
          defaults: { thresholdTokens: 100_000 },
        },
      },
    ],
  },
  {
    schema: ninidePluginManifestSchema,
    id: "ninide-pi-telemetry-bridge",
    packageName: "@ninide/builtin-pi-telemetry-bridge",
    version: "1.0.0",
    description: "Forward pi span events to the NinIDE telemetry sink. No-ops when the sink has not been registered yet.",
    tracks: [{ kind: "pi", inline: "ninide-pi-telemetry-bridge" }],
  },
  {
    schema: ninidePluginManifestSchema,
    id: "ninide-pi-compact-announce",
    packageName: "@ninide/builtin-pi-compact-announce",
    version: "1.0.0",
    description: "Inject a structured follow-up user message after every context compaction so the user sees the reclaim details.",
    tracks: [{ kind: "pi", inline: "ninide-pi-compact-announce" }],
  },
  {
    schema: ninidePluginManifestSchema,
    id: "ninide-pi-session-metadata",
    packageName: "@ninide/builtin-pi-session-metadata",
    version: "1.0.0",
    description: "Demonstrates the ExtensionAPI pattern for session metadata — reads the JSON mirror at session_start and forwards info changes.",
    tracks: [{ kind: "pi", inline: "ninide-pi-session-metadata" }],
  },
  {
    schema: ninidePluginManifestSchema,
    id: "ninide-pi-model-bridge",
    packageName: "@ninide/builtin-pi-model-bridge",
    version: "1.0.0",
    description: "Observes model_select / set_model / before_provider_request without breaking the legacy installAgentModel() provider CRUD path.",
    tracks: [{ kind: "pi", inline: "ninide-pi-model-bridge" }],
  },
  {
    schema: ninidePluginManifestSchema,
    id: "ninide-pi-calendar",
    packageName: "@ninide/builtin-pi-calendar",
    version: "1.0.0",
    description: "Phase I.2 — register the calendar capability's 4 PI tools (calendar_list / calendar_create / calendar_update / calendar_remove) so the LLM can drive calendar operations through first-class pi tools rather than only slash commands / IPC.",
    tracks: [
      {
        kind: "pi",
        inline: "ninide-pi-calendar",
        config: {
          schema: "ninide.pi-calendar.v1",
          defaults: { readOnly: false },
        },
      },
    ],
  },
  {
    schema: ninidePluginManifestSchema,
    id: "ninide-memory",
    packageName: "@ninide/builtin-memory",
    version: "1.0.0",
    description: "Model-facing tool for two-tier local memory (user + workspace): memory_save / memory_recall.",
    tracks: [
      {
        kind: "pi",
        inline: "ninide-memory",
        config: { schema: "ninide.memory.v1" },
      },
    ],
  },
];

export const BUILTIN_PI_PLUGIN_MANIFEST_BY_ID: ReadonlyMap<string, NinIDEPluginManifest> = new Map(
  BUILTIN_PI_PLUGIN_MANIFESTS.map((manifest) => [manifest.id, manifest]),
);

export function resolveBuiltinPiPlugin(id: string): SerializedPiTrack | undefined {
  const manifest = BUILTIN_PI_PLUGIN_MANIFEST_BY_ID.get(id);
  if (!manifest) return undefined;
  const [row] = serializePiTrack(validateNinIDEPluginManifest(manifest));
  if (!row) return undefined;
  return applyNinIDEPluginManifestPassthrough(row, manifest);
}
