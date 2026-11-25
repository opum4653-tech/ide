 
















export { AppFrame } from "./client/AppFrame";
export type { AppFrameProps } from "./client/AppFrame";

declare module "@ninide/ui-slots" {
  interface SlotMap {
     
    "sidebar": {
      kind: "single";
      scope: "root";
      owner: {
        collapsed: boolean;
        width: number;
      };
    };
     
    "conversation": {
      kind: "single";
      scope: "session-maybe";
      owner: Record<string, never>;
    };
     






     
    "shell.overlay": {
      kind: "list";
      scope: "root";
    };
     










    "root": {
      kind: "single";
      scope: "root";
      owner: Record<string, never>;
    };
  }
}
