/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export {
  APP_PLUGIN_PROTOCOL,
  APP_PLUGIN_SCHEMA,
  appPluginTracks,
  type ExtensionApiStub,
  type AppCordisSink,
  type AppHarnessDeclaration,
  type AppHarnessSink,
  type AppPlugin,
  type AppPluginTrack,
  type AppSerializablePlugin,
  type AppSerializedExtensionFactory,
  type AppSerializedPlugin,
  type AppSlotContribution,
  type AppSlotMap,
  type AppUISink,
} from "./types";

export {
  detectTracks,
  parsePluginManifest,
  parsePluginPackageJson,
  parseSlotContribution,
  PluginManifestError,
  pluginManifestSchema,
  packageJsonShapeSchema,
  manifestCoreSchema,
  type PluginManifestInput,
  type PackageJsonInput,
} from "./manifest";

export {
  defineExtension,
  type Extension,
  type ExtensionApi,
  type ExtensionConfig,
  type PluginManifest,
} from "./author";

export {
  drainPendingDiagnostics,
  identityPathResolver,
  isSerializedPlugin,
  manifestToExtensionFactory,
  SERIALIZER_PROTOCOL,
  SERIALIZER_SCHEMA,
  serializePluginManifest,
  setDiagnosticSink,
  type ManifestPathResolver,
} from "./serializer";
