/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useState } from "react";
import { Check, MoreHorizontal, PlusCircle, RefreshCw, Search as SearchIcon } from "lucide-react";
import { DropdownMenu, DropdownMenuDivider } from "@app/primitives";
import { APP_BRAND_NAME } from "@app/platform/appVersion";
import { MarketplacePanel } from "./MarketplacePanel";
import { PluginsPanel } from "./PluginsPanel";
import { ConnectorsPanel } from "./ConnectorsPanel";
import { SkillsPanel } from "./SkillsPanel";
import styles from "./CustomizePage.module.css";

export type CustomizeTab = "discover" | "connectors" | "skills" | "installed" | "marketplace" | "mcp";

const PRIMARY_TABS: ReadonlyArray<{ id: "discover" | "connectors" | "skills"; label: string }> = [
  { id: "discover", label: "Discover" },
  { id: "connectors", label: "Connectors" },
  { id: "skills", label: "Skills" },
];

const MENU_SECTIONS: ReadonlyArray<{ id: "discover" | "connectors" | "skills" | "installed"; label: string }> = [
  { id: "discover", label: "Discover" },
  { id: "connectors", label: "Connectors" },
  { id: "skills", label: "Skills" },
  { id: "installed", label: "Installed Plugins" },
];

function normalizeTab(raw: CustomizeTab): "discover" | "connectors" | "skills" | "installed" {
  if (raw === "marketplace" || raw === "discover") return "discover";
  if (raw === "mcp" || raw === "connectors") return "connectors";
  if (raw === "skills") return "skills";
  return "installed";
}

export interface CustomizePageProps {
  sessionId?: string;
  initialTab?: CustomizeTab;
  onToast?: (msg: string) => void;
}

export function CustomizePage({ sessionId, initialTab = "discover", onToast }: CustomizePageProps) {
  const [tab, setTab] = useState<"discover" | "connectors" | "skills" | "installed">(
    normalizeTab(initialTab),
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [addSourceNonce, setAddSourceNonce] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedSource, setSelectedSource] = useState("all");
  const [sourceOptions, setSourceOptions] = useState<
    ReadonlyArray<{ sourceUrlOrPath: string; sourceName: string; count: number }>
  >([]);

  const handleSourcesLoaded = useCallback(
    (sources: ReadonlyArray<{ sourceUrlOrPath: string; sourceName: string; count: number }>) => {
      setSourceOptions(sources);
    },
    [],
  );

  const showSearch = tab !== "installed";

  return (
    <div className={styles.root} data-testid="customize-page">
      <div className={styles.scrollArea}>
        <div className={styles.container}>
          <div className={styles.topBar}>
            <nav className={styles.navTabs} aria-label="Customize sections" role="tablist">
              {PRIMARY_TABS.map((item) => {
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`${styles.navTab} ${active ? styles.navTabActive : ""}`}
                    onClick={() => setTab(item.id)}
                    data-testid={`customize-tab-${item.id}`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>

            <div className={styles.topBarRight}>
              <DropdownMenu
                open={menuOpen}
                onOpenChange={setMenuOpen}
                onClose={() => setMenuOpen(false)}
                preferredPosition="below"
                align="right"
                role="menu"
                ariaLabel="Customize options"
                trigger={
                  <button
                    type="button"
                    className={styles.menuBtn}
                    aria-label="Customize options menu"
                    title="More options"
                    data-testid="customize-sections-menu"
                  >
                    <MoreHorizontal size={16} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                }
              >
                {MENU_SECTIONS.map((section) => {
                  const active = tab === section.id;
                  return (
                    <button
                      key={section.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      className={`app-dropdown__item ${active ? "app-dropdown__item--active" : ""}`}
                      onClick={() => {
                        setTab(section.id);
                        setMenuOpen(false);
                      }}
                    >
                      <span className="app-dropdown__item-icon" aria-hidden="true">
                        {active ? <Check size={13} strokeWidth={2} /> : null}
                      </span>
                      <span className="app-dropdown__item-label">{section.label}</span>
                    </button>
                  );
                })}
                {tab === "discover" && (
                  <>
                    <DropdownMenuDivider />
                    <button
                      type="button"
                      role="menuitem"
                      className="app-dropdown__item"
                      onClick={() => {
                        setRefreshNonce((n) => n + 1);
                        setMenuOpen(false);
                      }}
                    >
                      <span className="app-dropdown__item-icon" aria-hidden="true">
                        <RefreshCw size={13} />
                      </span>
                      <span className="app-dropdown__item-label">Refresh Sources</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="app-dropdown__item"
                      onClick={() => {
                        setAddSourceNonce((n) => n + 1);
                        setMenuOpen(false);
                      }}
                    >
                      <span className="app-dropdown__item-icon" aria-hidden="true">
                        <PlusCircle size={13} />
                      </span>
                      <span className="app-dropdown__item-label">Add Source</span>
                    </button>
                    {sourceOptions.length > 0 && (
                      <>
                        <DropdownMenuDivider />
                        <button
                          type="button"
                          role="menuitemradio"
                          aria-checked={selectedSource === "all"}
                          className={`app-dropdown__item ${selectedSource === "all" ? "app-dropdown__item--active" : ""}`}
                          onClick={() => {
                            setSelectedSource("all");
                            setMenuOpen(false);
                          }}
                        >
                          <span className="app-dropdown__item-icon" aria-hidden="true">
                            {selectedSource === "all" ? <Check size={13} strokeWidth={2} /> : null}
                          </span>
                          <span className="app-dropdown__item-label">
                            All Sources ({sourceOptions.length})
                          </span>
                        </button>
                        {sourceOptions.map((src) => {
                          const active = selectedSource === src.sourceUrlOrPath;
                          return (
                            <button
                              key={src.sourceUrlOrPath || src.sourceName}
                              type="button"
                              role="menuitemradio"
                              aria-checked={active}
                              className={`app-dropdown__item ${active ? "app-dropdown__item--active" : ""}`}
                              onClick={() => {
                                setSelectedSource(src.sourceUrlOrPath);
                                setMenuOpen(false);
                              }}
                            >
                              <span className="app-dropdown__item-icon" aria-hidden="true">
                                {active ? <Check size={13} strokeWidth={2} /> : null}
                              </span>
                              <span className="app-dropdown__item-label">
                                {src.sourceName} ({src.count})
                              </span>
                            </button>
                          );
                        })}
                      </>
                    )}
                  </>
                )}
              </DropdownMenu>
            </div>
          </div>

          <div className={styles.heroRow}>
            <div className={styles.heroText}>
              <h2 className={styles.heroTitle}>{`Customize ${APP_BRAND_NAME}`}</h2>
              <p className={styles.heroSubtitle}>
                {`Add apps, skills, and plugins so ${APP_BRAND_NAME} can work smarter for you`}
              </p>
            </div>
            {showSearch && (
              <div className={styles.searchBox}>
                <SearchIcon size={15} className={styles.searchIcon} aria-hidden="true" />
                <input
                  type="text"
                  className={styles.searchInput}
                  placeholder="Search"
                  aria-label="Search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  data-testid="marketplace-header-search"
                />
              </div>
            )}
          </div>

          <div className={styles.content}>
            {tab === "discover" && (
              <MarketplacePanel
                sessionId={sessionId}
                embedded
                categorized
                hideSearch
                hideStats
                showSourceFilter={false}
                showRefreshAction={false}
                showAddSourceAction={false}
                selectedSource={selectedSource}
                onSourcesLoaded={handleSourcesLoaded}
                searchQuery={searchQuery}
                onSearchQueryChange={setSearchQuery}
                refreshSignal={refreshNonce}
                addSourceSignal={addSourceNonce}
                onToast={onToast}
              />
            )}
            {tab === "connectors" && (
              <ConnectorsPanel
                sessionId={sessionId}
                searchQuery={searchQuery}
                onBrowseDiscover={() => setTab("discover")}
                onToast={onToast}
              />
            )}
            {tab === "skills" && (
              <SkillsPanel searchQuery={searchQuery} onToast={onToast} />
            )}
            {tab === "installed" && (
              <PluginsPanel sessionId={sessionId} embedded onToast={onToast} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
