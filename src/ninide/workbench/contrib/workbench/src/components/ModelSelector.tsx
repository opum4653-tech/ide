/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/// <reference path="../types/monacoScrollableElement.d.ts" />

import { DropdownMenu } from "@ninide/ui-primitives";
import { shortModelLabel } from "@ninide/ui-shared";
import { ChevronDown, Check, Settings2, Search } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DomScrollableElement } from "monaco-editor/esm/vs/base/browser/ui/scrollbar/scrollableElement";
import { positionPickerMenu, type PickerMenuPosition } from "../controller/pickerMenuLayout";

export type CapabilityHint = "vision" | "tools" | "reasoning" | "json_mode" | "streaming";

export interface ModelOption {
  id: string;
  label?: string;
   
  providerKind?: string;
   
  providerId?: string;

  apiBackend?: "chat_completions" | "responses" | "messages";

  capabilities?: CapabilityHint[];
}

export function inferCapabilities(m: ModelOption): CapabilityHint[] {
  if (m.capabilities && m.capabilities.length > 0) return m.capabilities;
  const id = (m.id + " " + (m.label ?? "")).toLowerCase();
  const out: CapabilityHint[] = [];
  if (m.apiBackend === "messages") {
    out.push("vision", "tools", "reasoning", "json_mode");
    return out;
  }
  if (m.apiBackend === "responses") {
    out.push("vision", "tools", "json_mode");
    return out;
  }
  if (/gpt-4|gpt-5|o3|o4|claude|gemini|grok|qwen-vl|deepseek-vl|llava|vision|vl/i.test(id)) {
    out.push("vision");
  }
  if (/gpt-4|gpt-5|o3|o4|claude|gemini|grok|qwen|function[-_ ]?calling|tools/i.test(id)) {
    out.push("tools");
  }
  if (/o3|o4|deepseek-r1|reasoning|claude.*opus|claude.*sonnet.*4|qwen.*qwen|thinking/i.test(id)) {
    out.push("reasoning");
  }
  if (/gpt-4|gpt-3\.5|claude|gemini/i.test(id)) {
    out.push("json_mode");
  }
  return out;
}

export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh";

const EMPTY_LABEL = "No models configured";
const MODEL_MENU_MAX_HEIGHT = 12 * 22;

function ModelSelectorMenuContent({
  menuId,
  models,
  modelId,
  autoMode,
  autoModeAvailable,
  activeIndex,
  maxHeight,
  onSelect,
  onToggleAutoMode,
  onOpenSettings,
  onActiveIndexChange,
}: {
  menuId: string;
  models: ModelOption[];
  modelId?: string;
  autoMode: boolean;
  autoModeAvailable: boolean;
  activeIndex: number;
  maxHeight?: number;
  onSelect: (index: number) => void;
  onToggleAutoMode?: () => void;
  onOpenSettings?: () => void;
  onActiveIndexChange: (index: number) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const scrollableRef = useRef<DomScrollableElement | null>(null);
  const [listElement, setListElement] = useState<HTMLUListElement | null>(null);
  const listMaxHeight = maxHeight ? Math.max(120, maxHeight - 44) : 216;

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const list = document.createElement("ul");
    list.className = "model-selector__list";
    list.setAttribute("role", "presentation");
    list.style.maxHeight = `${listMaxHeight}px`;
    const scrollable = new DomScrollableElement(list, {
      horizontal: 0,
      verticalScrollbarSize: 6,
      verticalSliderSize: 6,
      useShadows: false,
    });
    const scrollableNode = scrollable.getDomNode();
    scrollableNode.classList.add("model-selector__scrollable");
    host.appendChild(scrollableNode);
    scrollableRef.current = scrollable;
    setListElement(list);

    return () => {
      scrollableRef.current = null;
      scrollable.dispose();
      host.replaceChildren();
    };
  }, []);

  useLayoutEffect(() => {
    const scrollable = scrollableRef.current;
    if (!scrollable || !listElement) return;

    listElement.style.maxHeight = `${listMaxHeight}px`;
    scrollable.scanDomNode();
    const rafId = requestAnimationFrame(() => scrollable.scanDomNode());
    if (activeIndex < 0) return () => cancelAnimationFrame(rafId);

    const activeOption = listElement.querySelector<HTMLElement>(
      `[data-option-index="${activeIndex}"]`,
    );
    if (!activeOption) return () => cancelAnimationFrame(rafId);

    const scrollTop = scrollable.getScrollPosition().scrollTop;
    const listTop = listElement.getBoundingClientRect().top;
    const optionRect = activeOption.getBoundingClientRect();
    const optionTop = optionRect.top - listTop + scrollTop;
    const optionBottom = optionRect.bottom - listTop + scrollTop;
    if (optionTop < scrollTop) {
      scrollable.setScrollPosition({ scrollTop: optionTop });
    } else if (optionBottom > scrollTop + listElement.clientHeight) {
      scrollable.setScrollPosition({
        scrollTop: optionBottom - listElement.clientHeight,
      });
    }
    return () => cancelAnimationFrame(rafId);
  }, [activeIndex, autoMode, autoModeAvailable, listElement, listMaxHeight, models]);

  return (
    <>
      <div ref={hostRef} className="model-selector__scroll-host" />
      {listElement &&
        createPortal(
          <>
            {autoModeAvailable && (
              <>
                <li
                  id={`${menuId}-opt-0`}
                  role="option"
                  data-option-index="0"
                  aria-selected={autoMode}
                  aria-describedby={autoMode ? `${menuId}-auto-info` : undefined}
                  className={
                    "model-selector__item model-selector__auto-item" +
                    (activeIndex === 0 ? " model-selector__item--focused" : "")
                  }
                  onMouseEnter={() => onActiveIndexChange(0)}
                  onClick={onToggleAutoMode}
                >
                  <span className="model-selector__item-label">Auto</span>
                  <span
                    className={
                      "model-selector__toggle" +
                      (autoMode ? " model-selector__toggle--checked" : "")
                    }
                    aria-hidden="true"
                  >
                    <span className="model-selector__toggle-thumb" />
                  </span>
                </li>
                {autoMode && (
                  <li
                    id={`${menuId}-auto-info`}
                    className="model-selector__auto-info"
                    role="presentation"
                  >
                    Automatically selects a suitable configured model for each request.
                  </li>
                )}
              </>
            )}
            {models.length === 0 && !autoMode && (
              <li className="model-selector__empty" role="presentation">
                <span>{EMPTY_LABEL}</span>
                {onOpenSettings ? (
                  <button
                    type="button"
                    className="model-selector__empty-action"
                    onClick={onOpenSettings}
                  >
                    <Settings2 size={12} strokeWidth={1.75} />
                    Open settings
                  </button>
                ) : null}
              </li>
            )}
            {!autoMode && models.map((model, index) => {
              const optionIndex = index + (autoModeAvailable ? 1 : 0);
              const isActive = model.id === modelId;
              const isFocused = optionIndex === activeIndex;
              const prevGroup = index > 0 ? modelGroupKey(models[index - 1]) : null;
              const currGroup = modelGroupKey(model);
              const showDivider =
                (index === 0 && autoModeAvailable) ||
                (prevGroup !== null && prevGroup !== currGroup);
              return (
                <li
                  key={model.id}
                  role="presentation"
                  style={{ display: "contents" }}
                >
                  {showDivider && <div className="model-selector__divider" role="separator" />}
                  <div
                    id={`${menuId}-opt-${optionIndex}`}
                    role="option"
                    data-option-index={optionIndex}
                    aria-selected={isActive}
                    className={
                      "model-selector__item" +
                      (isFocused ? " model-selector__item--focused" : "")
                    }
                    onMouseEnter={() => onActiveIndexChange(optionIndex)}
                    onClick={() => onSelect(optionIndex)}
                  >
                    <div className="model-selector__item-main">
                      <span className="model-selector__item-label">
                        {model.label || model.id}
                      </span>
                      {isActive && <Check size={14} className="model-selector__check" />}
                    </div>
                  </div>
                </li>
              );
            })}
          </>,
          listElement,
        )}
    </>
  );
}

function optionKey(m: ModelOption): string {
  return (m.label || m.id).toLowerCase();
}

function modelGroupKey(m: ModelOption): string {
  const label = (m.label || m.id).trim().toLowerCase();
  const token = label.split(/[\s\-_/:]+/)[0] ?? label;
  return token.replace(/[0-9.]+$/, "") || token;
}

export function ModelSelector({
  modelId,
  models,
  onModelChange,
  autoMode = false,
  onAutoModeChange,
  onOpenSettings,
}: {
  modelId?: string;
  models: ModelOption[];
  onModelChange: (id: string) => void;
  autoMode?: boolean;
  onAutoModeChange?: (enabled: boolean) => void | Promise<void>;
  onOpenSettings?: () => void;
}) {
  const baseId = useId();
  const menuId = `${baseId}-menu`;
  const triggerId = `${baseId}-trigger`;
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [typeahead, setTypeahead] = useState("");
  const [query, setQuery] = useState("");
  const typeaheadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuPosition, setMenuPosition] = useState<PickerMenuPosition | null>(null);

  const sortedModels = useMemo(
    () =>
      [...models].sort((a, b) =>
        (a.label || a.id).localeCompare(b.label || b.id, undefined, {
          numeric: true,
          sensitivity: "base",
        }),
      ),
    [models],
  );

  const filteredModels = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return sortedModels;
    return sortedModels.filter((model) =>
      (model.label || model.id).toLowerCase().includes(normalized),
    );
  }, [sortedModels, query]);

  const autoModeAvailable =
    typeof onAutoModeChange === "function" && (models.length > 0 || autoMode);
  const isAutoModeActive = autoModeAvailable && autoMode;
  const total = autoModeAvailable
    ? isAutoModeActive ? 1 : filteredModels.length + 1
    : filteredModels.length;

  const defaultActive = useMemo(() => {
    if (isAutoModeActive) return 0;
    const idx = filteredModels.findIndex((m) => m.id === modelId);
    return idx >= 0 ? idx + (autoModeAvailable ? 1 : 0) : 0;
  }, [isAutoModeActive, autoModeAvailable, modelId, filteredModels]);

  useEffect(() => {
    if (open) {
      setActiveIndex(total > 0 ? defaultActive : -1);
      setTypeahead("");
      setQuery("");
    }
  }, [open, defaultActive, total]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target;
      if (
        target instanceof Node &&
        (rootRef.current?.contains(target) || menuRef.current?.contains(target))
      ) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const positionMenu = useCallback(() => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger || !menu) return;

    const nextPosition = positionPickerMenu(trigger, menu, MODEL_MENU_MAX_HEIGHT);
    setMenuPosition((previous) =>
      previous &&
      previous.left === nextPosition.left &&
      previous.top === nextPosition.top &&
      previous.width === nextPosition.width &&
      previous.maxHeight === nextPosition.maxHeight &&
      previous.anchorPosition === nextPosition.anchorPosition &&
      previous.anchorAlignment === nextPosition.anchorAlignment
        ? previous
        : nextPosition,
    );
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setMenuPosition(null);
      return;
    }

    setMenuPosition(null);
    const frame = window.requestAnimationFrame(() => {
      positionMenu();
      menuRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, positionMenu, isAutoModeActive, total]);

  useEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    if (!trigger) return;

    const reposition = () => positionMenu();
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);

    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(reposition);
    if (observer) {
      observer.observe(trigger);
      if (menuRef.current) observer.observe(menuRef.current);
    }

    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
      observer?.disconnect();
    };
  }, [open, positionMenu]);

  const handleTypeahead = useCallback(
    (key: string) => {
      if (key.length !== 1 || !/[a-z0-9]/i.test(key)) return;
      const next = (typeahead + key).toLowerCase();
      setTypeahead(next);
      if (typeaheadTimer.current) clearTimeout(typeaheadTimer.current);
      typeaheadTimer.current = setTimeout(() => setTypeahead(""), 500);
      if (autoModeAvailable && "auto".startsWith(next)) {
        setActiveIndex(0);
        return;
      }
      const idx = filteredModels.findIndex((m) => optionKey(m).startsWith(next));
      if (idx >= 0 && !isAutoModeActive) setActiveIndex(idx + (autoModeAvailable ? 1 : 0));
    },
    [typeahead, filteredModels, isAutoModeActive, autoModeAvailable],
  );

  const activeId = activeIndex >= 0 ? `${menuId}-opt-${activeIndex}` : undefined;

  const onTriggerKey = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setOpen(true);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
       
      setActiveIndex(Math.max(0, total - 1));
    } else if (/[a-z0-9]/i.test(e.key)) {
       
      e.preventDefault();
      setOpen(true);
      handleTypeahead(e.key);
    }
  };

  const selectIndex = (idx: number) => {
    if (idx < 0 || idx >= total) return;
    if (autoModeAvailable && idx === 0) {
      void onAutoModeChange?.(!isAutoModeActive);
      return;
    }
    const modelIndex = idx - (autoModeAvailable ? 1 : 0);
    const model = filteredModels[modelIndex];
    if (!model) return;
    onModelChange(model.id);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onMenuKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (total === 0) return;
    switch (e.key) {
      case "ArrowDown": {
        e.preventDefault();
        setActiveIndex((i) => (i + 1) % total);
        break;
      }
      case "ArrowUp": {
        e.preventDefault();
        setActiveIndex((i) => (i <= 0 ? total - 1 : i - 1));
        break;
      }
      case "Home": {
        e.preventDefault();
        setActiveIndex(0);
        break;
      }
      case "End": {
        e.preventDefault();
        setActiveIndex(total - 1);
        break;
      }
      case "Enter":
      case " ": {
        e.preventDefault();
        selectIndex(activeIndex);
        break;
      }
      case "Escape": {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
        break;
      }
      case "Tab": {
         
        setOpen(false);
        break;
      }
      default:
        handleTypeahead(e.key);
    }
  };

  const current = models.find((m) => m.id === modelId);

  const rawModelLabel = current?.label || current?.id || (models.length === 0 ? "" : modelId || "");
  const modelLabel = shortModelLabel(rawModelLabel) || rawModelLabel;
  const triggerLabel = isAutoModeActive
    ? "Auto"
    : modelLabel || (models.length === 0 ? EMPTY_LABEL : "Select model");

  return (
    <div className="model-selector" ref={rootRef}>
      <DropdownMenu
        open={open}
        onOpenChange={setOpen}
        onClose={() => setOpen(false)}
        trigger={
          <button
            id={triggerId}
            ref={triggerRef}
            title={isAutoModeActive ? "Auto" : rawModelLabel || undefined}
            className="model-selector__trigger"
            onKeyDown={onTriggerKey}
            type="button"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls={menuId}
          >
            <span className="model-selector__label">{triggerLabel}</span>
            <ChevronDown size={14} strokeWidth={1.75} className="model-selector__arrow" />
          </button>
        }
        className="model-selector__menu"
        preferredPosition="above"
        align="left"
        maxHeight={MODEL_MENU_MAX_HEIGHT}
        role="listbox"
        id={menuId}
        ariaLabelledBy={triggerId}
        ariaActiveDescendant={activeId}
        tabIndex={-1}
        onKeyDown={onMenuKey}
        menuRef={menuRef}
      >
          <div className="model-selector__search">
            <Search size={14} strokeWidth={1.75} aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search models"
              aria-label="Search models"
              autoFocus
              onKeyDown={(event) => event.stopPropagation()}
            />
          </div>
          <ModelSelectorMenuContent
            menuId={menuId}
            models={filteredModels}
            modelId={modelId}
            autoMode={isAutoModeActive}
            autoModeAvailable={autoModeAvailable}
            activeIndex={activeIndex}
            maxHeight={menuPosition?.maxHeight}
            onSelect={selectIndex}
            onToggleAutoMode={
              onAutoModeChange
                ? () => { void onAutoModeChange(!isAutoModeActive); }
                : undefined
            }
            onOpenSettings={
              onOpenSettings
                ? () => {
                    setOpen(false);
                    onOpenSettings();
                  }
                : undefined
            }
            onActiveIndexChange={setActiveIndex}
          />
      </DropdownMenu>
    </div>
  );
}
