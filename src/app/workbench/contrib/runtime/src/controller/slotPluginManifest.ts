/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  appPluginManifestSchema,
  serializeSlotTrack,
  validateAppPluginManifest,
  type AppPluginManifest,
  type SerializedSlotTrack,
} from "@app/plugin-host/plugin-manifest";
import type { UiPlugin } from "@app/ui-slots";

export interface BuiltinUiPluginSlotTrack {

  readonly pkg: string;
   
  load: () => Promise<UiPlugin["apply"]>;
   
  readonly description?: string;
   
  readonly configDefaults?: Record<string, unknown>;
}

export function toAppPluginManifest(track: BuiltinUiPluginSlotTrack): AppPluginManifest {
  return validateAppPluginManifest({
    schema: appPluginManifestSchema,
    id: track.pkg,
    packageName: track.pkg,
    version: "0.0.0",
    ...(track.description ? { description: track.description } : {}),
    tracks: [
      {
        kind: "slot",
        source: track.pkg,
        ...(track.configDefaults ? { config: { defaults: track.configDefaults } } : {}),
      },
    ],
  });
}

export function serializeBuiltinUiSlotTrack(track: BuiltinUiPluginSlotTrack): SerializedSlotTrack {
  const [row] = serializeSlotTrack(toAppPluginManifest(track));
  if (!row) throw new Error(`slot-plugin-manifest: ${track.pkg} did not serialise to a slot track row`);
  return row;
}
