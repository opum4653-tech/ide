 












import {
  registerAllBuiltinUis,
  getRuntime,
  lastRegisteredPackageCount,
  type UiRuntime,
} from "@ninide/ui-runtime/client";

 
export function bootstrapDesktopRuntime(): () => void {
  const reg = registerAllBuiltinUis();
   
  void getRuntime();
  return () => reg.dispose();
}

 
export function desktopBuiltinCount(): number {
  return lastRegisteredPackageCount();
}

 
export type { UiRuntime };
export { getRuntime };
