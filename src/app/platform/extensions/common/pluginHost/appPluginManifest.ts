/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const appPluginManifestSchema = "app.plugin.v1" as const;

export type AppPluginTrackKind = "pi" | "harness" | "slot" | "cordis";

export interface AppPluginTrackConfig {

  schema?: string;

  defaults?: Record<string, unknown>;
}

export interface AppPluginTrack {
  kind: AppPluginTrackKind;
   
  inline?: string;
   
  source?: string;
   
  name?: string;
   
  config?: AppPluginTrackConfig;
   
  inject?: readonly string[];
   
  disabled?: boolean;
}

export interface AppPluginManifest {
  schema: typeof appPluginManifestSchema;
  id: string;
   
  packageName?: string;
   
  version?: string;
   
  tracks: readonly AppPluginTrack[];
   
  description?: string;
   
  flags?: { readonly [key: string]: unknown };
}

export class AppPluginManifestError extends Error {
  constructor(manifestId: string, message: string) {
    super(`app-plugin-manifest: ${manifestId} ${message}`);
    this.name = "AppPluginManifestError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function recordArrayField(
  manifest: AppPluginManifest,
  trackIndex: number,
  field: string,
  value: unknown,
): readonly string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string")) {
    throw new AppPluginManifestError(manifest.id, `track[${trackIndex}].${field} must be an array of strings`);
  }
  return [...value];
}

export function validateAppPluginManifest(input: unknown): AppPluginManifest {
  if (!isRecord(input)) {
    throw new AppPluginManifestError("<unknown>", "manifest must be an object");
  }
  const id = input.id;
  if (typeof id !== "string" || !id.trim()) {
    throw new AppPluginManifestError("<unknown>", "manifest.id must be a non-empty string");
  }
  if (input.schema !== appPluginManifestSchema) {
    throw new AppPluginManifestError(
      id,
      `manifest.schema must be "${appPluginManifestSchema}" (got ${JSON.stringify(input.schema)})`,
    );
  }
  const tracksRaw = input.tracks;
  if (!Array.isArray(tracksRaw) || tracksRaw.length === 0) {
    throw new AppPluginManifestError(id, "manifest.tracks must be a non-empty array");
  }
  const tracks: AppPluginTrack[] = tracksRaw.map((entry, trackIndex) => {
    if (!isRecord(entry)) {
      throw new AppPluginManifestError(id, `track[${trackIndex}] must be an object`);
    }
    if (entry.kind !== "pi" && entry.kind !== "harness" && entry.kind !== "slot" && entry.kind !== "cordis") {
      throw new AppPluginManifestError(
        id,
        `track[${trackIndex}].kind must be one of pi|harness|slot|cordis (got ${JSON.stringify(entry.kind)})`,
      );
    }
    const inline = entry.inline;
    const source = entry.source;
    if ((inline === undefined) === (source === undefined)) {
      throw new AppPluginManifestError(
        id,
        `track[${trackIndex}] (kind=${entry.kind}) must declare exactly one of inline or source`,
      );
    }
    if (inline !== undefined && typeof inline !== "string") {
      throw new AppPluginManifestError(id, `track[${trackIndex}].inline must be a string when present`);
    }
    if (source !== undefined && typeof source !== "string") {
      throw new AppPluginManifestError(id, `track[${trackIndex}].source must be a string when present`);
    }
    const config = entry.config;
    let normalizedConfig: AppPluginTrackConfig | undefined;
    if (config !== undefined) {
      if (!isRecord(config)) {
        throw new AppPluginManifestError(id, `track[${trackIndex}].config must be an object when present`);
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
      ...(recordArrayField({ id } as AppPluginManifest, trackIndex, "inject", entry.inject) === undefined
        ? {}
        : { inject: recordArrayField({ id } as AppPluginManifest, trackIndex, "inject", entry.inject)! }),
      ...(entry.disabled === true ? { disabled: true } : {}),
    };
  });
  const flags = isRecord(input.flags) ? { ...input.flags } : undefined;
  return {
    schema: appPluginManifestSchema,
    id,
    ...(typeof input.packageName === "string" ? { packageName: input.packageName } : {}),
    ...(typeof input.version === "string" ? { version: input.version } : {}),
    tracks,
    ...(typeof input.description === "string" ? { description: input.description } : {}),
    ...(flags ? { flags } : {}),
  };
}

export interface SerializedNinsorTrack {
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
  | SerializedNinsorTrack
  | SerializedHarnessTrack
  | SerializedSlotTrack
  | SerializedCordisTrack;

function mergedConfig(track: AppPluginTrack): Record<string, unknown> | undefined {
  if (!track.config) return undefined;
  if (!track.config.defaults) return undefined;
  return { ...track.config.defaults };
}

export function serializeNinsorTrack(manifest: AppPluginManifest): readonly SerializedNinsorTrack[] {
  return manifest.tracks.filter((track): track is AppPluginTrack & { kind: "pi" } => track.kind === "pi").map((track) => {
    if (!track.inline && !track.source) {
      throw new AppPluginManifestError(manifest.id, `pi track is missing both inline and source`);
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
  manifest: AppPluginManifest,
): readonly SerializedHarnessTrack[] {
  return manifest.tracks.filter((track): track is AppPluginTrack & { kind: "harness" } => track.kind === "harness").map((track) => {
    if (!track.inline && !track.source) {
      throw new AppPluginManifestError(manifest.id, `harness track is missing both inline and source`);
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
  manifest: AppPluginManifest,
): readonly SerializedSlotTrack[] {
  return manifest.tracks.filter((track): track is AppPluginTrack & { kind: "slot" } => track.kind === "slot").map((track) => {
    if (!track.source) {
      throw new AppPluginManifestError(manifest.id, `slot track requires source (inline slots are not yet supported by Phase K.2)`);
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
  manifest: AppPluginManifest,
): readonly SerializedCordisTrack[] {
  return manifest.tracks.filter((track): track is AppPluginTrack & { kind: "cordis" } => track.kind === "cordis").map((track) => {
    if (!track.inline && !track.source) {
      throw new AppPluginManifestError(manifest.id, `cordis track is missing both inline and source`);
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

export function listAppPluginManifestTracks(
  manifest: AppPluginManifest,
): readonly AppPluginTrackKind[] {
  const seen = new Set<AppPluginTrackKind>();
  for (const track of manifest.tracks) seen.add(track.kind);
  return [...seen];
}

export function applyAppPluginManifestPassthrough<T extends object>(
  track: T,
  manifest: AppPluginManifest,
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
