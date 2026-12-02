/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { z } from "zod";
import {
  NINIDE_PLUGIN_PROTOCOL,
  NINIDE_PLUGIN_SCHEMA,
  type NinIDESerializablePlugin,
  type NinIDESerializedExtensionFactory,
  type NinIDESlotContribution,
  type NinIDESlotMap,
} from "./types";

export { NINIDE_PLUGIN_PROTOCOL, NINIDE_PLUGIN_SCHEMA };

const slotContributionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("react-component"),
    component: z.string().min(1),
    props: z.record(z.string(), z.unknown()).optional(),
  }),
  z.object({
    type: z.literal("menu-item"),
    label: z.string().min(1),
    accelerator: z.string().optional(),
    onClick: z.string().min(1),
  }),
  z.object({
    type: z.literal("status-bar"),
    id: z.string().min(1),
    getText: z.string().min(1),
  }),
]);

const harnessDeclarationSchema = z
  .object({
    contributes: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

const serializedPiSchema = z
  .object({
    handlers: z.record(z.string(), z.string().min(1)).optional(),
    tools: z.array(z.string().min(1)).optional(),
    commands: z.array(z.string().min(1)).optional(),
    factory: z.unknown().optional(),
  })
  .strict();

export const manifestCoreSchema = z
  .object({
    schema: z.literal(NINIDE_PLUGIN_SCHEMA).optional(),
    protocol: z.literal(NINIDE_PLUGIN_PROTOCOL).optional(),
    name: z.string().min(1).regex(/^[A-Za-z0-9_./@-]+$/, {
      message: "name must match /^[A-Za-z0-9_./@-]+$/",
    }),
    version: z
      .string()
      .min(1)
      .regex(/^\d+\.\d+\.\d+(?:[-+].+)?$/, {
        message: "version must be a semver string (e.g. 1.0.0 or 1.0.0-rc.1)",
      }),
    engines: z
      .object({
        ninide: z.string().min(1).optional(),
      })
      .strict()
      .optional(),
    main: z.string().min(1).optional(),
    pi: serializedPiSchema.optional(),
    ui: z.record(z.string(), slotContributionSchema).optional(),
    harness: harnessDeclarationSchema.optional(),
  })
  .strict();

export const pluginManifestSchema = manifestCoreSchema;

export type PluginManifestInput = z.infer<typeof manifestCoreSchema>;

export const packageJsonShapeSchema = z
  .object({
    name: z.string().min(1),
    version: z.string().min(1),
    ninide: manifestCoreSchema.optional(),
  })
  .passthrough();

export type PackageJsonInput = z.infer<typeof packageJsonShapeSchema>;

export class PluginManifestError extends Error {
  readonly issues: ReadonlyArray<string>;
  readonly path: string;

  constructor(path: string, issues: ReadonlyArray<string>) {
    const header = `invalid NinIDE plugin manifest at ${path}`;
    super(`${header}\n${issues.map((i) => `  - ${i}`).join("\n")}`);
    this.name = "PluginManifestError";
    this.path = path;
    this.issues = issues;
  }
}

function issuesToStrings(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.length === 0 ? "<root>" : issue.path.join(".");
    return `${path}: ${issue.message}`;
  });
}

function toSerializable(parsed: PluginManifestInput): NinIDESerializablePlugin {
  const pi = parsed.pi as NinIDESerializedExtensionFactory | undefined;
  const ui: NinIDESlotMap | undefined = parsed.ui
    ? (parsed.ui as NinIDESlotMap)
    : undefined;
  return {
    name: parsed.name,
    version: parsed.version,
    ...(parsed.engines ? { engines: parsed.engines } : {}),
    ...(parsed.main ? { main: parsed.main } : {}),
    ...(pi ? { pi } : {}),
    ...(ui ? { ui } : {}),
    ...(parsed.harness ? { harness: parsed.harness } : {}),
  } as NinIDESerializablePlugin;
}

export function detectTracks(input: PluginManifestInput): ReadonlyArray<string> {
  const tracks: string[] = [];
  if (input.pi) tracks.push("pi");
  if (input.ui) tracks.push("ui");
  if (input.harness) tracks.push("harness");

  return tracks;
}

export function parsePluginManifest(
  raw: unknown,
  sourcePath = "<plugin.json>",
): NinIDESerializablePlugin {
  const result = manifestCoreSchema.safeParse(raw);
  if (!result.success) {
    throw new PluginManifestError(sourcePath, issuesToStrings(result.error));
  }
  const parsed = result.data;
  const tracks = detectTracks(parsed);
  if (tracks.length === 0) {
    throw new PluginManifestError(sourcePath, [
      "manifest must declare at least one track (pi / ui / harness). The cordis track is runtime-only and cannot be statically declared.",
    ]);
  }
  return toSerializable(parsed);
}

export function parsePluginPackageJson(
  raw: unknown,
  sourcePath = "<package.json>",
): NinIDESerializablePlugin {

  const envelopeShape = z
    .object({
      name: z.string().min(1),
      version: z.string().min(1),
      ninide: z
        .object({
          schema: z.literal(NINIDE_PLUGIN_SCHEMA).optional(),
          protocol: z.literal(NINIDE_PLUGIN_PROTOCOL).optional(),
          name: z.string().min(1).optional(),
          version: z.string().min(1).optional(),
          engines: z
            .object({ ninide: z.string().min(1).optional() })
            .strict()
            .optional(),
          main: z.string().min(1).optional(),
          pi: serializedPiSchema.optional(),
          ui: z.record(z.string(), slotContributionSchema).optional(),
          harness: harnessDeclarationSchema.optional(),
        })
        .strict()
        .optional(),
    })
    .passthrough();
  const pkgResult = envelopeShape.safeParse(raw);
  if (!pkgResult.success) {
    throw new PluginManifestError(sourcePath, issuesToStrings(pkgResult.error));
  }
  const pkg = pkgResult.data;
  const block = pkg.ninide;
  if (!block) {
    throw new PluginManifestError(sourcePath, [
      "package.json does not contain an `ninide` field; cannot derive a plugin manifest from it.",
    ]);
  }

  const merged: PluginManifestInput = {
    name: pkg.name,
    version: pkg.version,
    ...block,
    ...(block.name ? { name: block.name } : {}),
    ...(block.version ? { version: block.version } : {}),
  };
  const result = manifestCoreSchema.safeParse(merged);
  if (!result.success) {
    throw new PluginManifestError(sourcePath, issuesToStrings(result.error));
  }
  const parsed = result.data;
  const tracks = detectTracks(parsed);
  if (tracks.length === 0) {
    throw new PluginManifestError(sourcePath, [
      "ninide block must declare at least one track (pi / ui / harness).",
    ]);
  }
  return toSerializable(parsed);
}

export function parseSlotContribution(raw: unknown): NinIDESlotContribution {
  const result = slotContributionSchema.safeParse(raw);
  if (!result.success) {
    throw new PluginManifestError("<slot>", issuesToStrings(result.error));
  }
  return result.data as NinIDESlotContribution;
}
