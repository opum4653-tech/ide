 














import type { SlotMap } from "@ninide/ui-slots";
import type { LibraryPageProps, LibrarySectionProps } from "./section-contract";

export type { SlotMap };

export { LibraryPage } from "./LibraryPage";
export type { LibraryPageProps, LibrarySectionProps };
export {
  LIBRARY_SECTION_IDS,
  defineLibrarySection,
  readLibrarySectionMeta,
} from "./section-contract";
export type {
  LibrarySectionComponent,
  LibrarySectionIconId,
  LibrarySectionMeta,
} from "./section-contract";
export {
  CloudStorageSection,
  InspirationSection,
  KnowledgeSection,
  LIBRARY_SECTIONS,
  MyFilesSection,
} from "./sections";

declare module "@ninide/ui-slots" {
  interface SlotMap {
     



    "placeholder.library": {
      kind: "single";
      scope: "root";
      owner: LibraryPageProps;
    };
     





    "library.section": {
      kind: "list";
      scope: "root";
      owner: LibrarySectionProps;
    };
  }
}
