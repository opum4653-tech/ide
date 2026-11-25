 
















export { CloudStoragePanel } from "./CloudStoragePanel";
export { KnowledgeBasePanel } from "./KnowledgeBasePanel";
export { MyFilesPanel } from "./MyFilesPanel";


declare module "@ninide/ui-slots" {
  interface SlotMap {
     



    "placeholder.my-files": { kind: "single"; scope: "root" };
     



    "placeholder.cloud-storage": { kind: "single"; scope: "root" };
     



    "placeholder.knowledge-base": { kind: "single"; scope: "root" };
  }
}
