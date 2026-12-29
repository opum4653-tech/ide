/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useState } from "react";
import { Pencil, RotateCcw, Search, X } from "lucide-react";
import {
  flattenModels,
  internalReload,
  providersList,
} from "@app/contract/ninsorAgentClient";
import {
  describeDynamicModelCommand,
  matchesShortcutQuery,
  useKeybindingEntries,
  workbenchKeybindingService,
} from "@app/keybinding";
import { KeybindingRecorder } from "@app/keybinding/react";
import { localize } from "@app/nls";
import { Button, RefreshButton, SkeletonShapeBlock } from "@app/primitives";

async function syncModelsIntoKeybindings(forceCatalogReload: boolean): Promise<void> {
  try {
    if (forceCatalogReload && typeof internalReload === "function") {
      await internalReload("models").catch(() => undefined);
    }
    if (typeof providersList !== "function" || typeof flattenModels !== "function") return;
    const list = await providersList();
    if (!list) return;
    const models = flattenModels({ providers: list.providers, models: list.models });
    workbenchKeybindingService.setDynamicCommands(
      "models",
      models.map((model) => describeDynamicModelCommand(model.id, model.label, model.providerId)),
    );
  } catch {
    // Ignore when IPC catalog bridge is unavailable
  }
}

export function ShortcutsSettingsPage() {
  const entries = useKeybindingEntries();
  const [query, setQuery] = useState("");
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    void syncModelsIntoKeybindings(false);
  }, []);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    setRecordingId(null);
    try {
      await Promise.all([
        workbenchKeybindingService.refreshFromStorage(),
        syncModelsIntoKeybindings(true),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, []);

  const filtered = useMemo(
    () => entries.filter((entry) => matchesShortcutQuery(query, entry)),
    [entries, query],
  );

  const hasCustomizations = useMemo(
    () => entries.some((entry) => entry.source === "user" || entry.source === "unbound"),
    [entries],
  );

  return (
    <div className="settings-section" data-testid="settings-page-shortcuts">
      <h2 className="settings-section__title">
        {localize("settings.shortcuts.title", "Keyboard Shortcuts")}
      </h2>
      <p className="settings-section__desc">
        {localize(
          "settings.shortcuts.desc",
          "Search, inspect, and customize keyboard shortcuts across menus and commands.",
        )}
      </p>

      <div className="settings-shortcuts-toolbar">
        <div className="settings-search">
          <Search size={13} strokeWidth={1.75} className="settings-search__icon" aria-hidden="true" />
          <input
            type="search"
            className="settings-search__input"
            placeholder={localize(
              "settings.shortcuts.searchPlaceholder",
              "Search shortcuts, commands, or filters (@source:user, @unbound)...",
            )}
            aria-label={localize("settings.shortcuts.searchAria", "Search keyboard shortcuts")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            data-testid="shortcuts-search-input"
          />
          {query && (
            <button
              type="button"
              className="settings-search__clear"
              onClick={() => setQuery("")}
              aria-label={localize("settings.shortcuts.clearSearch", "Clear search")}
              data-testid="shortcuts-search-clear"
            >
              <X size={12} strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        </div>
        <RefreshButton
          className="settings-icon-btn"
          aria-label={localize("settings.shortcuts.refreshAria", "Refresh keyboard shortcuts")}
          title={localize("settings.shortcuts.refreshTitle", "Refresh keyboard shortcuts")}
          iconSize={13}
          loading={refreshing}
          onRefresh={handleRefresh}
          data-testid="shortcuts-refresh-btn"
        />
      </div>

      {refreshing ? (
        <SkeletonShapeBlock shape="settings-rows" count={6} />
      ) : (
        <div className="settings-group">
          {filtered.length === 0 ? (
          <div className="settings-group__row" data-testid="shortcuts-empty-state">
            <div className="settings-group__info">
              <div className="settings-group__title">
                {localize("settings.shortcuts.emptyTitle", "No matching keyboard shortcuts")}
              </div>
              <div className="settings-group__desc">
                {localize(
                  "settings.shortcuts.emptyDesc",
                  "Try another command name, key name, or clear the search filter.",
                )}
              </div>
            </div>
          </div>
        ) : (
          filtered.map((entry) => {
            const isRecording = recordingId === entry.commandId;
            return (
              <div
                key={entry.commandId}
                className="settings-group__row"
                data-testid={`shortcut-row-${entry.commandId}`}
              >
                <div className="settings-group__info">
                  <div className="settings-group__title">
                    {entry.title}
                    {entry.source === "user" && (
                      <span className="settings-shortcuts-row__source">
                        {localize("settings.shortcuts.sourceUser", "User")}
                      </span>
                    )}
                  </div>
                  <div className="settings-group__desc">
                    {entry.category} · {entry.description}
                  </div>
                </div>
                <div
                  className="settings-group__control settings-shortcuts-row__control"
                  onDoubleClick={() => {
                    if (entry.editable) setRecordingId(entry.commandId);
                  }}
                >
                  {isRecording ? (
                    <KeybindingRecorder
                      commandId={entry.commandId}
                      commandTitle={entry.title}
                      onSaved={() => setRecordingId(null)}
                      onCancel={() => setRecordingId(null)}
                    />
                  ) : (
                    <>
                      {entry.label ? (
                        <kbd
                          className="shortcuts-list__key"
                          data-testid={`shortcut-key-${entry.commandId}`}
                        >
                          {entry.label}
                        </kbd>
                      ) : (
                        <span
                          className="settings-shortcuts-row__unbound"
                          data-testid={`shortcut-key-${entry.commandId}`}
                        >
                          {localize("settings.shortcuts.unbound", "Unbound")}
                        </span>
                      )}
                      {entry.editable && (
                        <div className="settings-shortcuts-row__actions">
                          <button
                            type="button"
                            className="settings-shortcuts-row__btn settings-shortcuts-row__edit"
                            aria-label={localize(
                              "settings.shortcuts.editAria",
                              "Edit shortcut for {0}",
                              entry.title,
                            )}
                            title={localize("settings.shortcuts.editTitle", "Change keybinding")}
                            data-testid={`shortcut-edit-${entry.commandId}`}
                            onClick={() => setRecordingId(entry.commandId)}
                          >
                            <Pencil size={12} strokeWidth={1.75} aria-hidden="true" />
                          </button>
                          {(entry.source === "user" || entry.source === "unbound") && (
                            <button
                              type="button"
                              className="settings-shortcuts-row__btn"
                              aria-label={localize(
                                "settings.shortcuts.resetOneAria",
                                "Reset shortcut for {0}",
                                entry.title,
                              )}
                              title={localize("settings.shortcuts.resetOneTitle", "Reset to default")}
                              data-testid={`shortcut-reset-${entry.commandId}`}
                              onClick={() =>
                                workbenchKeybindingService.resetCommandKeybinding(entry.commandId)
                              }
                            >
                              <RotateCcw size={12} strokeWidth={1.75} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
        </div>
      )}

      <div className="settings-actions">
        <Button
          size="sm"
          variant="secondary"
          disabled={!hasCustomizations}
          leadingIcon={<RotateCcw size={12} strokeWidth={1.75} />}
          onClick={() => {
            setRecordingId(null);
            workbenchKeybindingService.resetAllKeybindings();
          }}
          data-testid="shortcuts-reset-defaults"
        >
          {localize("settings.shortcuts.resetDefault", "Reset to Defaults")}
        </Button>
      </div>
    </div>
  );
}
