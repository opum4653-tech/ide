 















export * from "./slots";
export * from "./runtime";

 
export type {
  SlotKind,
  SlotScope,
  SlotSpec,
  SlotEntryDef,
  SlotCoreLike,
  UiPlugin,
  UiRuntimeContext,
  ChildrenDecl,
  SlotCore,
} from "@ninide/ui-slots";

 
export {
  SlotProvider,
  useUiRuntime,
  useUiRuntimeHook,
  useSessionHook,
  useSessionsHook,
  useWorkspacesHook,
  useSlotHook,
  useCurrentSessionId,
  applyUiRuntime,
  registerAllBuiltinUis,
  getRuntime,
  lastRegisteredPackageCount,
} from "@ninide/ui-runtime/client";
