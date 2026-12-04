/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/// <reference path="../../types/monacoScrollableElement.d.ts" />

import { permissionModeGet, permissionModeSet } from "@ninide/ui-contract/pi-client";
import { useT } from "@/lib/platform/localization";
import { DropdownMenu } from "@ninide/ui-primitives";
import { Bug, Check, ChevronDown, Infinity as InfinityIcon, ListTodo, MessageSquare, type LucideIcon } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { DomScrollableElement } from "monaco-editor/esm/vs/base/browser/ui/scrollbar/scrollableElement";

import type { PermissionMode } from "@ninide/ui-contract/pi-client";
import { positionPickerMenu, type PickerMenuPosition } from "../../controller/pickerMenuLayout";

const MODE_IDS: readonly PermissionMode[] = [
  "agent",
  "plan",
  "debug",
  "ask",
];
const MODE_ICONS: Record<PermissionMode, LucideIcon> = {
  agent: InfinityIcon,
  plan: ListTodo,
  debug: Bug,
  ask: MessageSquare,
};
const MENU_MAX_HEIGHT = 12 * 22;

export function PermissionPicker({
  onToast,
  triggerLabel,
}: {
  onToast?: (msg: string) => void;
  triggerLabel?: string;
}) {
  const id = useId();
  const menuId = `${id}-permission-menu`;
  const triggerId = `${id}-permission-trigger`;
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<PermissionMode>("agent");
  const [busy, setBusy] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [typeahead, setTypeahead] = useState("");
  const [menuPosition, setMenuPosition] = useState<PickerMenuPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const typeaheadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const labelAgent = useT("permission.modes.agent");
  const labelPlan = useT("permission.modes.plan");
  const labelDebug = useT("permission.modes.debug");
  const labelAsk = useT("permission.modes.ask");
  const failedPrefix = useT("permission.mode_change_failed");
  const labels = useMemo<Record<PermissionMode, string>>(
    () => ({
      agent: labelAgent,
      plan: labelPlan,
      debug: labelDebug,
      ask: labelAsk,
    }),
    [labelAgent, labelPlan, labelDebug, labelAsk],
  );
  const visibleModes = MODE_IDS;
  const defaultActive = Math.max(0, visibleModes.indexOf(mode));
  const ActiveModeIcon = MODE_ICONS[mode];

  useEffect(() => {
    let mounted = true;
    permissionModeGet()
      .then((nextMode) => {
        if (!mounted) return;
        setMode(nextMode);
      })
      .catch((error) => {
        if (mounted) {
          onToast?.(`${failedPrefix}:${String(error).replace(/^Error:\s*/, "")}`);
        }
      });
    return () => {
      mounted = false;
    };
  }, [failedPrefix, onToast]);

  useEffect(() => {
    if (open) {
      setActiveIndex(defaultActive);
      setTypeahead("");
    }
  }, [open, defaultActive]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target;
      if (target instanceof Node && menuRef.current?.contains(target)) return;
      if (target instanceof Node && triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const positionMenu = useCallback(() => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger || !menu) return;

    const nextPosition = positionPickerMenu(trigger, menu, MENU_MAX_HEIGHT);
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
  }, [open, positionMenu, mode]);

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

  useEffect(
    () => () => {
      if (typeaheadTimer.current) clearTimeout(typeaheadTimer.current);
    },
    [],
  );

  const handleTypeahead = useCallback(
    (key: string) => {
      if (key.length !== 1 || !/[a-z0-9]/i.test(key)) return;
      const next = (typeahead + key).toLowerCase();
      setTypeahead(next);
      if (typeaheadTimer.current) clearTimeout(typeaheadTimer.current);
      typeaheadTimer.current = setTimeout(() => setTypeahead(""), 500);
      const index = visibleModes.findIndex((option) =>
        labels[option].toLowerCase().startsWith(next),
      );
      if (index >= 0) setActiveIndex(index);
    },
    [labels, typeahead, visibleModes],
  );

  const selectMode = useCallback(
    async (nextMode: PermissionMode) => {
      if (busy) return;
      if (nextMode === mode) {
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }

      setBusy(true);
      try {
        await permissionModeSet(nextMode);
        setMode(nextMode);
        setOpen(false);
        triggerRef.current?.focus();
      } catch (error) {
        onToast?.(`${failedPrefix}:${String(error).replace(/^Error:\s*/, "")}`);
      } finally {
        setBusy(false);
      }
    },
    [busy, failedPrefix, mode, onToast],
  );

  const onTriggerKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setOpen(true);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      setActiveIndex(visibleModes.length - 1);
    } else if (/[a-z0-9]/i.test(event.key)) {
      event.preventDefault();
      setOpen(true);
      handleTypeahead(event.key);
    } else {
      handleTypeahead(event.key);
    }
  };

  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setActiveIndex((index) => (index + 1) % visibleModes.length);
        break;
      case "ArrowUp":
        event.preventDefault();
        setActiveIndex((index) =>
          index <= 0 ? visibleModes.length - 1 : index - 1,
        );
        break;
      case "Home":
        event.preventDefault();
        setActiveIndex(0);
        break;
      case "End":
        event.preventDefault();
        setActiveIndex(visibleModes.length - 1);
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        if (!busy && activeIndex >= 0) {
          void selectMode(visibleModes[activeIndex]);
        }
        break;
      case "Escape":
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
        break;
      case "Tab":
        setOpen(false);
        break;
      default:
        handleTypeahead(event.key);
    }
  };

  return (
    <div className="model-selector permission-picker">
      <DropdownMenu
        open={open}
        onOpenChange={setOpen}
        onClose={() => setOpen(false)}
        trigger={
          <button
            id={triggerId}
            ref={triggerRef}
            type="button"
            className="model-selector__trigger"
            onKeyDown={onTriggerKey}
            title={triggerLabel ?? labels[mode]}
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls={menuId}
          >
            <ActiveModeIcon
              size={14}
              strokeWidth={1.75}
              className="permission-picker__trigger-icon"
              aria-hidden={true}
            />
            <span className="model-selector__label">
              {triggerLabel ?? labels[mode]}
            </span>
            <ChevronDown
              size={14}
              strokeWidth={1.75}
              className="model-selector__arrow"
            />
          </button>
        }
        className="model-selector__menu"
        preferredPosition="above"
        align="right"
        maxHeight={MENU_MAX_HEIGHT}
        role="listbox"
        id={menuId}
        ariaLabelledBy={triggerId}
        ariaActiveDescendant={
          activeIndex >= 0 ? `${menuId}-opt-${activeIndex}` : undefined
        }
        tabIndex={-1}
        onKeyDown={onMenuKey}
        menuRef={menuRef}
      >
        <PermissionPickerMenu
          menuId={menuId}
          mode={mode}
          visibleModes={visibleModes}
          labels={labels}
          busy={busy}
          activeIndex={activeIndex}
          onSelect={(nextMode) => void selectMode(nextMode)}
          onActiveIndexChange={setActiveIndex}
        />
      </DropdownMenu>
    </div>
  );
}

function PermissionPickerMenu({
  menuId,
  mode,
  visibleModes,
  labels,
  busy,
  activeIndex,
  onSelect,
  onActiveIndexChange,
}: {
  menuId: string;
  mode: PermissionMode;
  visibleModes: readonly PermissionMode[];
  labels: Record<PermissionMode, string>;
  busy: boolean;
  activeIndex: number;
  onSelect: (mode: PermissionMode) => void;
  onActiveIndexChange: (index: number) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const scrollableRef = useRef<DomScrollableElement | null>(null);
  const [listElement, setListElement] = useState<HTMLUListElement | null>(null);

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const list = document.createElement("ul");
    list.className = "model-selector__list";
    list.setAttribute("role", "presentation");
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

    scrollable.scanDomNode();
    if (activeIndex < 0) return;

    const activeOption = listElement.querySelector<HTMLElement>(
      `[data-option-index="${activeIndex}"]`,
    );
    if (!activeOption) return;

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
  }, [activeIndex, listElement, mode]);

  return (
    <>
      <div ref={hostRef} className="model-selector__scroll-host" />
      {listElement &&
        createPortal(
          <>
            {visibleModes.map((option, index) => {
              const selected = option === mode;
              const IconComp = MODE_ICONS[option];
              return (
                <li
                  key={option}
                  id={`${menuId}-opt-${index}`}
                  role="option"
                  data-option-index={index}
                  aria-selected={selected}
                  aria-disabled={busy}
                  className={
                    "ninide-dropdown__item permission-picker__item" +
                    (index === activeIndex
                      ? " ninide-dropdown__item--active model-selector__item--focused"
                      : "")
                  }
                  onMouseEnter={() => onActiveIndexChange(index)}
                  onClick={() => onSelect(option)}
                >
                  <span
                    className="ninide-dropdown__item-icon permission-picker__icon"
                    aria-hidden="true"
                  >
                    <IconComp size={14} strokeWidth={1.75} />
                  </span>
                  <span className="ninide-dropdown__item-label">
                    {labels[option]}
                  </span>
                  {selected ? (
                    <Check
                      size={12}
                      className="model-selector__check"
                      aria-hidden="true"
                    />
                  ) : null}
                </li>
              );
            })}
          </>,
          listElement,
        )}
    </>
  );
}
