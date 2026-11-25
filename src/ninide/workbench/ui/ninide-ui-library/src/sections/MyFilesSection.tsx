 





import { MyFilesPanel } from "@ninide/ui-files";
import { defineLibrarySection, type LibrarySectionProps } from "../section-contract";
import { LIBRARY_SECTION_IDS } from "../section-contract";

export const MyFilesSection = defineLibrarySection(
  {
    id: LIBRARY_SECTION_IDS.files,
    label: "我的文件",
    icon: "files",
    order: 10,
    hint: "任务成果与本地文件",
  },
  function MyFilesSection({ cwd, onToast }: LibrarySectionProps) {
    return <MyFilesPanel cwd={cwd} onToast={onToast} />;
  },
);
