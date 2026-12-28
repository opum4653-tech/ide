/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useState, type ComponentType } from "react";
import { Search } from "lucide-react";
import { localize } from "@app/nls";
import { Tabs, TabsList, TabsTrigger } from "@app/primitives";
import { useSlotComponents } from "@app/runtime/client";
import {
  CloudToolIcon,
  InspirationIcon,
  LibraryIcon,
  MoreMenuImaKnowledgeIcon,
  MyFilesIconV2,
} from "@app/primitives/icons";
import type { IconComponentProps } from "@app/primitives/icons";
import { MediaGallery } from "./MediaGallery";
import styles from "../styles/LibraryPage.module.css";
import {
  readLibrarySectionMeta,
  type LibraryPageProps,
  type LibrarySectionComponent,
  type LibrarySectionIconId,
} from "../controller/sectionContract";

type SectionIconComponent = ComponentType<Omit<IconComponentProps, "ref">>;

const MEDIA_TAB_ID = "media";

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

  const knownSection = (id?: string): string =>
    id && (id === MEDIA_TAB_ID || sections.some((s) => s.librarySection.id === id)) ? id : MEDIA_TAB_ID;

  const [activeId, setActiveId] = useState<string>(() => knownSection(initialSection));
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (initialSection) setActiveId(knownSection(initialSection));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSection]);

  const ActiveSection = sections.find((s) => s.librarySection.id === activeId);

  return (
    <Tabs
      className={styles.root}
      data-testid="library-page"
      value={activeId}
      onValueChange={setActiveId}
    >
      <div className={styles.scrollArea}>
        <div className={styles.container}>
          <div className={styles.topBar}>
            <TabsList
              className={styles.tabs}
              aria-label={localize("library.page.sectionsAria", "Library sections")}
            >
              <TabsTrigger
                value={MEDIA_TAB_ID}
                className={activeId === MEDIA_TAB_ID ? `${styles.tab} ${styles.tabActive}` : styles.tab}
                data-testid="library-rail-media"
                data-active={activeId === MEDIA_TAB_ID ? "true" : "false"}
              >
                <span className={styles.tabIcon} aria-hidden="true">
                  <LibraryIcon size="sm" />
                </span>
                <span>{localize("library.page.mediaTab", "Media")}</span>
              </TabsTrigger>
              {sections.map((Section) => {
                const meta = Section.librarySection;
                const isActive = meta.id === activeId;
                return (
                  <TabsTrigger
                    key={meta.id}
                    value={meta.id}
                    className={isActive ? `${styles.tab} ${styles.tabActive}` : styles.tab}
                    data-testid={`library-rail-${meta.id}`}
                    data-active={isActive ? "true" : "false"}
                    title={meta.hint ?? meta.label}
                  >
                    <span className={styles.tabIcon} aria-hidden="true">
                      <SectionIcon id={meta.icon} />
                    </span>
                    <span>{meta.label}</span>
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </div>

          <div className={styles.heroRow}>
            <div className={styles.heroText}>
              <h2 className={styles.heroTitle}>
                {localize("library.page.title", "Library")}
              </h2>
              <p className={styles.heroSubtitle}>
                {localize(
                  "library.page.subtitle",
                  "Browse media, files, and knowledge saved across your workspace",
                )}
              </p>
            </div>
            <div className={styles.searchBox}>
              <Search size={15} className={styles.searchIcon} aria-hidden="true" />
              <input
                type="text"
                className={styles.searchInput}
                placeholder={localize("library.page.searchPlaceholder", "Search")}
                aria-label={localize("library.page.searchAria", "Search library")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                data-testid="library-search"
              />
            </div>
          </div>

          <div
            className={styles.content}
            role="tabpanel"
            data-testid="library-content"
            data-section={activeId}
          >
            {ActiveSection ? (
              <ActiveSection
                active
                cwd={cwd}
                sessionId={sessionId}
                onToast={onToast}
                onLaunch={onLaunch}
                onOpenKnowledge={onOpenKnowledge}
              />
            ) : (
              <MediaGallery query={query} onToast={onToast} />
            )}
          </div>
        </div>
      </div>
    </Tabs>
  );
}
