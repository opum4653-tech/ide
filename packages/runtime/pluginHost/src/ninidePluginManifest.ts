/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const ninidePluginManifestSchema = "ninide.plugin.v1" as const;

export type NinIDEPluginTrackKind = "pi" | "harness" | "slot" | "cordis";

export interface NinIDEPluginTrackConfig {

  schema?: string;

  defaults?: Record<string, unknown>;
}

export interface NinIDEPluginTrack {
  kind: NinIDEPluginTrackKind;
   
  inline?: string;
   
  source?: string;
   
  name?: string;
   
  config?: NinIDEPluginTrackConfig;
   
  inject?: readonly string[];
   
  disabled?: boolean;
}

export interface NinIDEPluginManifest {
  schema: typeof ninidePluginManifestSchema;
  id: string;
   
  packageName?: string;
   
  version?: string;
   
  tracks: readonly NinIDEPluginTrack[];
   
  description?: string;
   
  flags?: { readonly [key: string]: unknown };
}

export class NinIDEPluginManifestError extends Error {
  constructor(manifestId: string, message: string) {
    super(`ninide-plugin-manifest: ${manifestId} ${message}`);
    this.name = "NinIDEPluginManifestError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function recordArrayField(
  manifest: NinIDEPluginManifest,
  trackIndex: number,
  field: string,
  value: unknown,
): readonly string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string")) {
    throw new NinIDEPluginManifestError(manifest.id, `track[${trackIndex}].${field} must be an array of strings`);
  }
  return [...value];
}

export function validateNinIDEPluginManifest(input: unknown): NinIDEPluginManifest {
  if (!isRecord(input)) {
    throw new NinIDEPluginManifestError("<unknown>", "manifest must be an object");
  }
  const id = input.id;
  if (typeof id !== "string" || !id.trim()) {
    throw new NinIDEPluginManifestError("<unknown>", "manifest.id must be a non-empty string");
  }
  if (input.schema !== ninidePluginManifestSchema) {
    throw new NinIDEPluginManifestError(
      id,
      `manifest.schema must be "${ninidePluginManifestSchema}" (got ${JSON.stringify(input.schema)})`,
    );
  }
  const tracksRaw = input.tracks;
  if (!Array.isArray(tracksRaw) || tracksRaw.length === 0) {
    throw new NinIDEPluginManifestError(id, "manifest.tracks must be a non-empty array");
  }
  const tracks: NinIDEPluginTrack[] = tracksRaw.map((entry, trackIndex) => {
    if (!isRecord(entry)) {
      throw new NinIDEPluginManifestError(id, `track[${trackIndex}] must be an object`);
    }
    if (entry.kind !== "pi" && entry.kind !== "harness" && entry.kind !== "slot" && entry.kind !== "cordis") {
      throw new NinIDEPluginManifestError(
        id,
        `track[${trackIndex}].kind must be one of pi|harness|slot|cordis (got ${JSON.stringify(entry.kind)})`,
      );
    }
    const inline = entry.inline;
    const source = entry.source;
    if ((inline === undefined) === (source === undefined)) {
      throw new NinIDEPluginManifestError(
        id,
        `track[${trackIndex}] (kind=${entry.kind}) must declare exactly one of inline or source`,
      );
    }
    if (inline !== undefined && typeof inline !== "string") {
      throw new NinIDEPluginManifestError(id, `track[${trackIndex}].inline must be a string when present`);
    }
    if (source !== undefined && typeof source !== "string") {
      throw new NinIDEPluginManifestError(id, `track[${trackIndex}].source must be a string when present`);
    }
    const config = entry.config;
    let normalizedConfig: NinIDEPluginTrackConfig | undefined;
    if (config !== undefined) {
      if (!isRecord(config)) {
        throw new NinIDEPluginManifestError(id, `track[${trackIndex}].config must be an object when present`);
      }
      normalizedConfig = {
        ...(typeof config.schema === "string" ? { schema: config.schema } : {}),
        ...(isRecord(config.defaults) ? { defaults: { ...config.defaults } } : {}),
      };
    }
    return {
      kind: entry.kind,
      ...(inline !== undefined ? { inline } : {}),
      ...(source !== undefined ? { source } : {}),
      ...(typeof entry.name === "string" ? { name: entry.name } : {}),
      ...(normalizedConfig ? { config: normalizedConfig } : {}),
      ...(recordArrayField({ id } as NinIDEPluginManifest, trackIndex, "inject", entry.inject) === undefined
        ? {}
        : { inject: recordArrayField({ id } as NinIDEPluginManifest, trackIndex, "inject", entry.inject)! }),
      ...(entry.disabled === true ? { disabled: true } : {}),
    };
  });
  const flags = isRecord(input.flags) ? { ...input.flags } : undefined;
  return {
    schema: ninidePluginManifestSchema,
    id,
    ...(typeof input.packageName === "string" ? { packageName: input.packageName } : {}),
    ...(typeof input.version === "string" ? { version: input.version } : {}),
    tracks,
    ...(typeof input.description === "string" ? { description: input.description } : {}),
    ...(flags ? { flags } : {}),
  };
}

export interface SerializedPiTrack {
  id: string;
  source: string;
  name?: string;
  config?: Record<string, unknown>;
  inject?: readonly string[];
  disabled?: boolean;
   
  trackKind: "pi";
}

export interface SerializedHarnessTrack {
  id: string;
  name: string;
  config?: Record<string, unknown>;
  inject?: readonly string[];
  disabled?: boolean;
  trackKind: "harness";
}

export interface SerializedSlotTrack {
  id: string;
  packageName?: string;
   
  source: string;

  apply?: unknown;
  config?: Record<string, unknown>;
  disabled?: boolean;
  trackKind: "slot";
}

export interface SerializedCordisTrack {
  id: string;
  source: string;
  config?: Record<string, unknown>;
  inject?: readonly string[];
  disabled?: boolean;
  trackKind: "cordis";
}

export type SerializedTrack =
  | SerializedPiTrack
  | SerializedHarnessTrack
  | SerializedSlotTrack
  | SerializedCordisTrack;

function mergedConfig(track: NinIDEPluginTrack): Record<string, unknown> | undefined {
  if (!track.config) return undefined;
  if (!track.config.defaults) return undefined;
  return { ...track.config.defaults };
}

export function serializePiTrack(manifest: NinIDEPluginManifest): readonly SerializedPiTrack[] {
  return manifest.tracks.filter((track): track is NinIDEPluginTrack & { kind: "pi" } => track.kind === "pi").map((track) => {
    if (!track.inline && !track.source) {
      throw new NinIDEPluginManifestError(manifest.id, `pi track is missing both inline and source`);
    }
    return {
      id: manifest.id,
      source: track.inline ?? track.source!,
      ...(track.name ? { name: track.name } : {}),
      ...(mergedConfig(track) ? { config: mergedConfig(track) } : {}),
      ...(track.inject ? { inject: [...track.inject] } : {}),
      ...(track.disabled === true ? { disabled: true } : {}),
      trackKind: "pi" as const,
    };
  });
}

export function serializeHarnessTrack(
  manifest: NinIDEPluginManifest,
): readonly SerializedHarnessTrack[] {
  return manifest.tracks.filter((track): track is NinIDEPluginTrack & { kind: "harness" } => track.kind === "harness").map((track) => {
    if (!track.inline && !track.source) {
      throw new NinIDEPluginManifestError(manifest.id, `harness track is missing both inline and source`);
    }
    return {
      id: manifest.id,
      name: track.inline ?? track.source!,
      ...(mergedConfig(track) ? { config: mergedConfig(track) } : {}),
      ...(track.inject ? { inject: [...track.inject] } : {}),
      ...(track.disabled === true ? { disabled: true } : {}),
      trackKind: "harness" as const,
    };
  });
}

export function serializeSlotTrack(
  manifest: NinIDEPluginManifest,
): readonly SerializedSlotTrack[] {
  return manifest.tracks.filter((track): track is NinIDEPluginTrack & { kind: "slot" } => track.kind === "slot").map((track) => {
    if (!track.source) {
      throw new NinIDEPluginManifestError(manifest.id, `slot track requires source (inline slots are not yet supported by Phase K.2)`);
    }
    return {
      id: manifest.id,
      ...(manifest.packageName ? { packageName: manifest.packageName } : {}),
      source: track.source,
      ...(track.name ? { apply: track.name } : {}),
      ...(mergedConfig(track) ? { config: mergedConfig(track) } : {}),
      ...(track.disabled === true ? { disabled: true } : {}),
      trackKind: "slot" as const,
    };
  });
}

export function serializeCordisTrack(
  manifest: NinIDEPluginManifest,
): readonly SerializedCordisTrack[] {
  return manifest.tracks.filter((track): track is NinIDEPluginTrack & { kind: "cordis" } => track.kind === "cordis").map((track) => {
    if (!track.inline && !track.source) {
      throw new NinIDEPluginManifestError(manifest.id, `cordis track is missing both inline and source`);
    }
    return {
      id: manifest.id,
      source: track.inline ?? track.source!,
      ...(mergedConfig(track) ? { config: mergedConfig(track) } : {}),
      ...(track.inject ? { inject: [...track.inject] } : {}),
      ...(track.disabled === true ? { disabled: true } : {}),
      trackKind: "cordis" as const,
    };
  });
}

export function listNinIDEPluginManifestTracks(
  manifest: NinIDEPluginManifest,
): readonly NinIDEPluginTrackKind[] {
  const seen = new Set<NinIDEPluginTrackKind>();
  for (const track of manifest.tracks) seen.add(track.kind);
  return [...seen];
}

export function applyNinIDEPluginManifestPassthrough<T extends object>(
  track: T,
  manifest: NinIDEPluginManifest,
): T {
  const passthrough = manifest.flags?.passthrough;
  if (passthrough !== true) return track;
  const config = (track as { config?: Record<string, unknown> }).config;
  return {
    ...track,
    ...(config !== undefined
      ? { config: { ...config, passthrough: true } }
      : { config: { passthrough: true } }),
  } as T;
}
