 
















export {
  NINIDE_PLUGIN_PROTOCOL,
  NINIDE_PLUGIN_SCHEMA,
  ninIDEPluginTracks,
  type ExtensionApiStub,
  type NinIDECordisSink,
  type NinIDEHarnessDeclaration,
  type NinIDEHarnessSink,
  type NinIDEPlugin,
  type NinIDEPluginTrack,
  type NinIDESerializablePlugin,
  type NinIDESerializedExtensionFactory,
  type NinIDESerializedPlugin,
  type NinIDESlotContribution,
  type NinIDESlotMap,
  type NinIDEUISink,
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
