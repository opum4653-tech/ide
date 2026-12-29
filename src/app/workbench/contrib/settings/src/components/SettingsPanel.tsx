/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DomScrollableElement } from "monaco-editor/esm/vs/base/browser/ui/scrollbar/scrollableElement";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Search, User, X } from "lucide-react";
import { useCommandHandler, useKeybindingLabel, workbenchKeybindingService } from "@app/keybinding";
import { localize } from "@app/nls";
import { Button, Modal } from "@app/primitives";
import { listen } from "@app/platform/electronApi";
import { useRendererContributions, useRendererSlot } from "@/lib/runtime/rendererPluginRuntime";
import { RendererContributionCard, RendererSlotView } from "@app/workbench";
import {
  casdoorOpenManagement,
  casdoorWorkbenchSummary,
  type CasdoorWorkbenchSummary,
} from "@/lib/casdoor/casdoorClient";
import {
  resolveAgentsSubTab,
  resolveSettingsTab,
  SETTINGS_ABOUT_TAB,
  SETTINGS_PRIMARY_TABS,
  SETTINGS_SEARCH_ENTRIES,
  type AgentsSubTab,
  type SectionId,
  type SettingsSearchEntry,
  type SettingsTabId,
} from "../controller/settingsNav";
import { AboutSettingsPage } from "./AboutSettingsPage";
import { AgentsSettingsPage } from "./AgentsSettingsPage";
import { BrowserNetworkPage } from "./BrowserNetworkPage";
import { CodeIntelligencePage } from "./CodeIntelligencePage";
import { GeneralSettingsPage } from "./GeneralSettingsPage";
import { ModelsSettingsPanel } from "./ModelsSettingsPanel";
import { ShortcutsSettingsPage } from "./ShortcutsSettingsPage";
import { SourceControlPage } from "./SourceControlPage";
import { VoiceSettingsPage } from "./VoiceSettingsPage";

export function SettingsPanel({
  open,
  onClose,
  embedded = false,
  onModelsChanged,
  initialSection = "general",
  onOpenEmailPlan: _onOpenEmailPlan,
  onOpenDataDirPicker,
  onReplayTour,
}: {
  open: boolean;
  onClose: () => void;
  embedded?: boolean;
  onModelsChanged?: () => void | Promise<void>;
  initialSection?: SectionId;
  onOpenEmailPlan?: (planId: string) => void;
  onOpenDataDirPicker?: () => void;
  onReplayTour?: () => void;
}) {
  const [activeTab, setActiveTab] = useState<SettingsTabId>(() => resolveSettingsTab(initialSection));
  const [agentsSubTab, setAgentsSubTab] = useState<AgentsSubTab>(() =>
    resolveAgentsSubTab(initialSection),
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [profile, setProfile] = useState<CasdoorWorkbenchSummary | null>(null);
  const findShortcut = useKeybindingLabel("actions.find");
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [scrollHost, setScrollHost] = useState<HTMLDivElement | null>(null);
  const scrollableRef = useRef<DomScrollableElement | null>(null);
  const [panelElement, setPanelElement] = useState<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const host = scrollHost;
    if (!host) return;

    const panel = document.createElement("div");
    panel.className = "settings-modal__panel";
    panel.style.height = "100%";
    panel.style.overflow = "hidden";

    const scrollable = new DomScrollableElement(panel, {
      horizontal: 0,
      verticalScrollbarSize: 6,
      verticalSliderSize: 6,
      useShadows: false,
    });
    const scrollableNode = scrollable.getDomNode();
    scrollableNode.classList.add("settings-modal__scrollable");
    host.appendChild(scrollableNode);
    scrollableRef.current = scrollable;
    setPanelElement(panel);

    let rafId = 0;
    const scheduleScan = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        scrollable.scanDomNode();
      });
    };

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(scheduleScan) : null;
    ro?.observe(host);
    ro?.observe(panel);
    const mo = typeof MutationObserver !== "undefined" ? new MutationObserver(scheduleScan) : null;
    mo?.observe(panel, { childList: true, subtree: true });
    scheduleScan();

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro?.disconnect();
      mo?.disconnect();
      scrollableRef.current = null;
      scrollable.dispose();
      host.replaceChildren();
      setPanelElement(null);
    };
  }, [scrollHost]);

  useLayoutEffect(() => {
    const scrollable = scrollableRef.current;
    if (!scrollable || !panelElement) return;
    scrollable.setScrollPosition({ scrollTop: 0 });
    scrollable.scanDomNode();
    const rafId = requestAnimationFrame(() => scrollable.scanDomNode());
    return () => cancelAnimationFrame(rafId);
  }, [activeTab, searchQuery, panelElement]);

  const pluginSettingsContributions = useRendererContributions("settings");
  const pluginSettingsSections = useRendererSlot("settings.section");
  const pluginSettingsGeneralItems = useRendererSlot("settings.general.item");

  useEffect(() => {
    if (!open) return;
    setActiveTab(resolveSettingsTab(initialSection));
    setAgentsSubTab(resolveAgentsSubTab(initialSection));
  }, [initialSection, open]);

  useEffect(() => {
    if (!open) return;
    let disposed = false;
    const loadProfile = () => {
      void casdoorWorkbenchSummary()
        .then((s) => {
          if (!disposed) setProfile(s);
        })
        .catch(() => {
          if (!disposed) setProfile(null);
        });
    };
    loadProfile();
    let clean: (() => void) | undefined;
    void listen("casdoor://auth", () => {
      if (!disposed) loadProfile();
    }).then((fn) => {
      if (disposed) fn();
      else clean = fn;
    });
    return () => {
      disposed = true;
      clean?.();
    };
  }, [open]);

  useCommandHandler(
    "actions.find",
    open
      ? () => {
          if (workbenchKeybindingService.isRecording()) return false;
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
          return true;
        }
      : undefined,
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (workbenchKeybindingService.isRecording()) return;
      if (e.key === "Escape") {
        if (searchQuery) {
          setSearchQuery("");
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, searchQuery]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return SETTINGS_SEARCH_ENTRIES.filter((entry) => {
      const haystack = `${entry.title} ${entry.description} ${entry.keywords}`.toLowerCase();
      return q.split(/\s+/).every((part) => haystack.includes(part));
    });
  }, [searchQuery]);

  const handleSelectSearchEntry = (entry: SettingsSearchEntry) => {
    setActiveTab(entry.tab);
    if (entry.tab === "agents" && entry.subTab) {
      setAgentsSubTab(entry.subTab as AgentsSubTab);
    }
    setSearchQuery("");
  };

  if (!open) return null;

  const isSignedIn = profile?.status === "signed_in" && Boolean(profile.identity);
  const profileName = isSignedIn
    ? (profile?.identity?.email ?? profile?.identity?.displayName ?? profile?.identity?.subject ?? "Account")
    : localize("settings.profile.localMode", "Local Workspace");
  const profilePlan = isSignedIn
    ? (profile?.identity?.organizations[0] ?? localize("settings.profile.enterprisePlan", "Enterprise"))
    : localize("settings.profile.freeLocal", "Not Signed In");

  const AboutIcon = SETTINGS_ABOUT_TAB.icon;
  const generalSubView = initialSection === "data" ? "data" : "none";

  const modalBody = (
    <div
      className={"settings-modal" + (embedded ? " settings-modal--page" : "")}
      role={embedded ? "region" : undefined}
      aria-label={embedded ? "Settings" : undefined}
    >
        <nav className="settings-modal__nav" aria-label="Settings Navigation">
          <button
            type="button"
            className="settings-profile-header"
            onClick={() => void casdoorOpenManagement()}
            title={profileName}
          >
            <span className="settings-profile-header__avatar" aria-hidden="true">
              <User size={15} strokeWidth={1.75} />
            </span>
            <span className="settings-profile-header__meta">
              <span className="settings-profile-header__name">{profileName}</span>
              <span className="settings-profile-header__plan">{profilePlan}</span>
            </span>
          </button>

          <div className="settings-search">
            <Search size={13} strokeWidth={1.75} className="settings-search__icon" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="search"
              className="settings-search__input"
              placeholder={localize("settings.search.placeholder", "Search settings")}
              aria-label="Search settings"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              data-testid="settings-search-input"
            />
            {searchQuery ? (
              <button
                type="button"
                className="settings-search__clear"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
              >
                <X size={12} />
              </button>
            ) : (
              <kbd className="settings-search__kbd">{findShortcut || "Ctrl+F"}</kbd>
            )}
          </div>

          <ul className="settings-navigation">
            {SETTINGS_PRIMARY_TABS.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    data-testid={item.testId}
                    className={
                      "settings-navigation__item" +
                      (activeTab === item.id ? " settings-navigation__item--active" : "")
                    }
                    onClick={() => {
                      setActiveTab(item.id);
                      setSearchQuery("");
                    }}
                  >
                    <span className="settings-navigation__icon">
                      <Icon size={16} strokeWidth={1.75} />
                    </span>
                    <span className="settings-navigation__label">{item.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="settings-nav__spacer" />

          <div className="settings-nav__footer">
            <button
              type="button"
              data-testid={SETTINGS_ABOUT_TAB.testId}
              className={
                "settings-navigation__item" +
                (activeTab === SETTINGS_ABOUT_TAB.id ? " settings-navigation__item--active" : "")
              }
              onClick={() => {
                setActiveTab(SETTINGS_ABOUT_TAB.id);
                setSearchQuery("");
              }}
            >
              <span className="settings-navigation__icon">
                <AboutIcon size={16} strokeWidth={1.75} />
              </span>
              <span className="settings-navigation__label">{SETTINGS_ABOUT_TAB.label}</span>
            </button>
          </div>
        </nav>

        <div className="settings-modal__content">
          {!embedded && (
            <button
              type="button"
              className="settings-modal__close"
              onClick={onClose}
              aria-label="Close Settings"
              title="Close (Esc)"
            >
              <X size={16} strokeWidth={1.75} />
            </button>
          )}

          <div ref={setScrollHost} className="settings-modal__scroll-host" />
          {panelElement && createPortal(
            <>
            {searchQuery.trim() ? (
              <div className="settings-section" data-testid="settings-search-results">
                <h2 className="settings-section__title">
                  {localize("settings.search.resultsTitle", "Search Results")}
                </h2>
                {searchResults.length === 0 ? (
                  <div className="settings-group">
                    <div className="settings-group__row">
                      <div className="settings-group__info">
                        <div className="settings-group__title">
                          {localize("settings.search.emptyTitle", "No matching settings")}
                        </div>
                        <div className="settings-group__desc">
                          {localize("settings.search.emptyDesc", "Try another keyword such as theme, layout, model, scope, or casdoor.")}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="settings-group">
                    {searchResults.map((entry) => (
                      <div key={entry.id} className="settings-group__row">
                        <div className="settings-group__info">
                          <div className="settings-group__title">{entry.title}</div>
                          <div className="settings-group__desc">{entry.description}</div>
                        </div>
                        <div className="settings-group__control">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => handleSelectSearchEntry(entry)}
                          >
                            {localize("settings.general.open", "Open")}
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : activeTab === "general" ? (
              <>
                <GeneralSettingsPage
                  onNavigateTab={setActiveTab}
                  onOpenDataDirPicker={onOpenDataDirPicker}
                  initialSubView={generalSubView}
                />
                {pluginSettingsGeneralItems.length > 0 && (
                  <div className="settings-plugin-contributions">
                    {pluginSettingsGeneralItems.map((entry) => (
                      <RendererSlotView
                        key={String(entry.options.id ?? entry.options.name)}
                        entry={entry}
                      />
                    ))}
                  </div>
                )}
              </>
            ) : activeTab === "shortcuts" ? (
              <ShortcutsSettingsPage />
            ) : activeTab === "model" ? (
              <ModelsSettingsPanel onModelsChanged={onModelsChanged} />
            ) : activeTab === "agents" ? (
              <AgentsSettingsPage initialSubTab={agentsSubTab} />
            ) : activeTab === "code" ? (
              <CodeIntelligencePage />
            ) : activeTab === "git" ? (
              <SourceControlPage />
            ) : activeTab === "browser" ? (
              <BrowserNetworkPage />
            ) : activeTab === "voice" ? (
              <VoiceSettingsPage />
            ) : (
              <AboutSettingsPage onReplayTour={onReplayTour} />
            )}

            {!searchQuery.trim() &&
              pluginSettingsSections
                .filter((entry) => entry.options.id !== "general" && entry.options.id !== "models")
                .map((entry) => (
                  <div
                    key={String(entry.options.id ?? entry.options.name)}
                    className="settings-plugin-contributions"
                  >
                    <RendererSlotView entry={entry} />
                  </div>
                ))}
            {!searchQuery.trim() && pluginSettingsContributions.length > 0 && (
              <div className="settings-plugin-contributions">
                {pluginSettingsContributions.map((contribution) => (
                  <RendererContributionCard key={contribution.id} contribution={contribution} />
                ))}
              </div>
            )}
            </>,
            panelElement,
          )}
        </div>
      </div>
  );

  if (embedded) {
    return (
      <div
        className="settings-modal-overlay settings-modal-overlay--page"
        role="region"
        aria-label="Settings"
      >
        {modalBody}
      </div>
    );
  }

  return (
    <Modal open={open} onClose={onClose} unstyledBody className="settings-modal" ariaLabel="Settings">
      {modalBody}
    </Modal>
  );
}
