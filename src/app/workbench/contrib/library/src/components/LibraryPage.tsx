/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useState, type ComponentType } from "react";
import { localize } from "@app/nls";
import { Tabs, TabsList, TabsTrigger } from "@app/ui-primitives";
import { useSlotComponents } from "@app/ui-runtime/client";
import {
  CloudToolIcon,
  InspirationIcon,
  LibraryIcon,
  MoreMenuImaKnowledgeIcon,
  MyFilesIconV2,
} from "@app/ui-primitives/icons";
import type { IconComponentProps } from "@app/ui-primitives/icons";
import styles from "../styles/LibraryPage.module.css";
import {
  readLibrarySectionMeta,
  type LibraryPageProps,
  type LibrarySectionComponent,
  type LibrarySectionIconId,
} from "../controller/sectionContract";

type SectionIconComponent = ComponentType<Omit<IconComponentProps, "ref">>;

const SECTION_ICONS: Record<LibrarySectionIconId, SectionIconComponent> = {
  files: MyFilesIconV2,
  artifacts: MyFilesIconV2,
  knowledge: MoreMenuImaKnowledgeIcon,
  cloud: CloudToolIcon,
  inspiration: InspirationIcon,
  generic: LibraryIcon,
};

function SectionIcon({ id }: { id?: LibrarySectionIconId }) {
  const Icon = (id && SECTION_ICONS[id]) || SECTION_ICONS.generic;
  return <Icon size="sm" />;
}

export function LibraryPage({
  initialSection,
  cwd,
  sessionId,
  onToast,
  onLaunch,
  onOpenKnowledge,
}: LibraryPageProps) {
  const entries = useSlotComponents("library.section");

  const sections = useMemo(() => {
    const out: LibrarySectionComponent[] = [];
    for (const entry of entries) {
      if (typeof entry !== "function") continue;
      if (!readLibrarySectionMeta(entry)) continue;
      out.push(entry as unknown as LibrarySectionComponent);
    }
    return out.sort(
      (a, b) => (a.librarySection.order ?? 0) - (b.librarySection.order ?? 0),
    );
  }, [entries]);

  const [activeId, setActiveId] = useState<string | undefined>(initialSection);

  useEffect(() => {
    if (initialSection) setActiveId(initialSection);
  }, [initialSection]);

  const ActiveSection =
    sections.find((s) => s.librarySection.id === activeId) ?? sections[0];

  return (
    <Tabs
      className={styles.root}
      data-testid="library-page"
      orientation="vertical"
      value={ActiveSection?.librarySection.id ?? ""}
      onValueChange={setActiveId}
    >
      <TabsList className={styles.rail} aria-label={localize("library.page.sectionsAria", "Library sections")}>
        <span className={styles.railTitle}>{localize("library.page.title", "Library")}</span>
        {sections.map((Section) => {
          const meta = Section.librarySection;
          const isActive = meta.id === ActiveSection?.librarySection.id;
          return (
            <TabsTrigger
              key={meta.id}
              value={meta.id}
              className={styles.railItem + (isActive ? " " + styles.railItemActive : "")}
              data-testid={`library-rail-${meta.id}`}
              data-active={isActive ? "true" : "false"}
              title={meta.hint ?? meta.label}
            >
              <span className={styles.railIcon} aria-hidden="true">
                <SectionIcon id={meta.icon} />
              </span>
              <span className={styles.railLabel}>{meta.label}</span>
            </TabsTrigger>
          );
        })}
      </TabsList>
      <div
        className={styles.content}
        role="tabpanel"
        data-testid="library-content"
        data-section={ActiveSection?.librarySection.id ?? ""}
      >
        {ActiveSection ? (
          <div className="placeholder-page placeholder-page--panel">
            <ActiveSection
              active
              cwd={cwd}
              sessionId={sessionId}
              onToast={onToast}
              onLaunch={onLaunch}
              onOpenKnowledge={onOpenKnowledge}
            />
          </div>
        ) : (
          <p className={styles.empty}>{localize("library.empty", "No library sections available.")}</p>
        )}
      </div>
    </Tabs>
  );
}
