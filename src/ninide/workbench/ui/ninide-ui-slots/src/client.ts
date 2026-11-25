 







import type { SlotCoreLike, UiRuntimeContext } from "./index";

export type { SlotCoreLike, UiRuntimeContext };

 
export function hasSlotCore(ctx: { slots?: unknown }): ctx is UiRuntimeContext & { slots: SlotCoreLike } {
  return !!ctx.slots && typeof (ctx.slots as SlotCoreLike).register === "function";
}
