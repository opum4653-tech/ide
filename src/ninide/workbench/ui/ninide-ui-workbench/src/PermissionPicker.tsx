/// <reference path="./monaco-scrollable-element.d.ts" />

import { permissionModeGet, permissionModeSet } from "@/lib/agent/pi-client";
import { useT } from "@/lib/platform/i18n";
import { AnchorPosition } from "@ninide/base/layout";
import { Check, ChevronDown } from "lucide-react";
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
import { positionPickerMenu, type PickerMenuPosition } from "./picker-menu-layout";

import type { PermissionMode } from "@/lib/agent/pi-client";

const MODE_IDS: readonly PermissionMode[] = [
  "default",
  "acceptEdits",
  "dontAsk",
  "plan",
  "bypassPermissions",
];
const MODE_ICONS: Record<PermissionMode, string> = {
  default: "codicon-shield",
  acceptEdits: "codicon-edit",
  dontAsk: "codicon-tools",
  plan: "codicon-lightbulb",
  bypassPermissions: "codicon-unlock",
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
  const [mode, setMode] = useState<PermissionMode>("default");
  const [busy, setBusy] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [typeahead, setTypeahead] = useState("");
  const [menuPosition, setMenuPosition] = useState<PickerMenuPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const typeaheadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastNonFullAccessMode = useRef<PermissionMode>("default");
  const labelDefault = useT("permission.modes.default");
  const labelAcceptEdits = useT("permission.modes.acceptEdits");
  const labelDontAsk = useT("permission.modes.dontAsk");
  const labelPlan = useT("permission.modes.plan");
  const labelFullAccess = useT("permission.modes.bypassPermissions");
  const fullAccessDescription = useT("permission.descriptions.bypassPermissions");
  const failedPrefix = useT("permission.mode_change_failed");
  const labels = useMemo<Record<PermissionMode, string>>(
    () => ({
      default: labelDefault,
      acceptEdits: labelAcceptEdits,
      dontAsk: labelDontAsk,
      plan: labelPlan,
      bypassPermissions: labelFullAccess,
    }),
    [
      labelAcceptEdits,
      labelDefault,
      labelDontAsk,
      labelFullAccess,
      labelPlan,
    ],
  );
  const visibleModes = useMemo<readonly PermissionMode[]>(
    () => (mode === "bypassPermissions" ? ["bypassPermissions"] : MODE_IDS),
    [mode],
  );
  const defaultActive = Math.max(0, visibleModes.indexOf(mode));

  useEffect(() => {
    let mounted = true;
    permissionModeGet()
      .then((nextMode) => {
        if (!mounted) return;
        setMode(nextMode);
        if (nextMode !== "bypassPermissions") {
          lastNonFullAccessMode.current = nextMode;
        }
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
      const togglingOffFullAccess =
        mode === "bypassPermissions" && nextMode === "bypassPermissions";
      const targetMode = togglingOffFullAccess
        ? lastNonFullAccessMode.current
        : nextMode;
      if (targetMode === mode) {
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }

      setBusy(true);
      try {
        await permissionModeSet(targetMode);
        if (targetMode === "bypassPermissions") {
          lastNonFullAccessMode.current = mode;
        } else {
          lastNonFullAccessMode.current = targetMode;
        }
        setMode(targetMode);
        const keepOpen =
          targetMode === "bypassPermissions" || togglingOffFullAccess;
        setOpen(keepOpen);
        if (!keepOpen) triggerRef.current?.focus();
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
      <button
        id={triggerId}
        ref={triggerRef}
        type="button"
        className="model-selector__trigger"
        onClick={() => setOpen((isOpen) => !isOpen)}
        onKeyDown={onTriggerKey}
        title={triggerLabel ?? labels[mode]}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={menuId}
      >
        <span className="model-selector__label">
          {triggerLabel ?? labels[mode]}
        </span>
        <ChevronDown
          size={14}
          strokeWidth={1.75}
          className="model-selector__arrow"
        />
      </button>
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <PermissionPickerMenu
            menuId={menuId}
            triggerId={triggerId}
            menuRef={menuRef}
            mode={mode}
            visibleModes={visibleModes}
            labels={labels}
            fullAccessDescription={fullAccessDescription}
            busy={busy}
            activeIndex={activeIndex}
            menuPosition={menuPosition}
            onKeyDown={onMenuKey}
            onSelect={(nextMode) => void selectMode(nextMode)}
            onActiveIndexChange={setActiveIndex}
          />,
          document.body,
        )}
    </div>
  );
}

function PermissionPickerMenu({
  menuId,
  triggerId,
  menuRef,
  mode,
  visibleModes,
  labels,
  fullAccessDescription,
  busy,
  activeIndex,
  menuPosition,
  onKeyDown,
  onSelect,
  onActiveIndexChange,
}: {
  menuId: string;
  triggerId: string;
  menuRef: RefObject<HTMLDivElement>;
  mode: PermissionMode;
  visibleModes: readonly PermissionMode[];
  labels: Record<PermissionMode, string>;
  fullAccessDescription: string;
  busy: boolean;
  activeIndex: number;
  menuPosition: PickerMenuPosition | null;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  onSelect: (mode: PermissionMode) => void;
  onActiveIndexChange: (index: number) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const scrollableRef = useRef<DomScrollableElement | null>(null);
  const [listElement, setListElement] = useState<HTMLUListElement | null>(null);
  const fullAccessActive = mode === "bypassPermissions";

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
  }, [activeIndex, listElement, menuPosition?.maxHeight, mode]);

  return (
    <div
      id={menuId}
      ref={menuRef}
      className="model-selector__menu dropdown-menu"
      role="listbox"
      aria-labelledby={triggerId}
      aria-activedescendant={
        activeIndex >= 0 ? `${menuId}-opt-${activeIndex}` : undefined
      }
      tabIndex={-1}
      onKeyDown={onKeyDown}
      data-placement={
        menuPosition?.anchorPosition === AnchorPosition.BELOW ? "bottom" : "top"
      }
      style={
        menuPosition
          ? {
              left: menuPosition.left,
              top: menuPosition.top,
              maxHeight: menuPosition.maxHeight,
              visibility: "visible",
            }
          : {
              left: 0,
              top: 0,
              maxHeight: MENU_MAX_HEIGHT,
              visibility: "hidden",
            }
      }
    >
      <div ref={hostRef} className="model-selector__scroll-host" />
      {listElement &&
        createPortal(
          <>
            {visibleModes.map((option, index) => {
              const selected = option === mode;
              return (
                <li
                  key={option}
                  id={`${menuId}-opt-${index}`}
                  role="option"
                  data-option-index={index}
                  aria-selected={selected}
                  aria-disabled={busy}
                  aria-describedby={
                    selected && fullAccessActive
                      ? `${menuId}-full-access-info`
                      : undefined
                  }
                  className={
                    "model-selector__item permission-picker__item" +
                    (index === activeIndex
                      ? " model-selector__item--focused"
                      : "")
                  }
                  onMouseEnter={() => onActiveIndexChange(index)}
                  onClick={() => onSelect(option)}
                >
                  <span
                    className={`codicon ${MODE_ICONS[option]} permission-picker__icon`}
                    aria-hidden="true"
                  />
                  <span className="model-selector__item-label">
                    {labels[option]}
                  </span>
                  {option === "bypassPermissions" ? (
                    <span
                      className={
                        "model-selector__toggle" +
                        (selected ? " model-selector__toggle--checked" : "")
                      }
                      aria-hidden="true"
                    >
                      <span className="model-selector__toggle-thumb" />
                    </span>
                  ) : selected ? (
                    <Check
                      size={14}
                      className="model-selector__check"
                      aria-hidden="true"
                    />
                  ) : null}
                </li>
              );
            })}
            {fullAccessActive && (
              <li
                id={`${menuId}-full-access-info`}
                className="model-selector__auto-info"
                role="presentation"
              >
                {fullAccessDescription}
              </li>
            )}
          </>,
          listElement,
        )}
    </div>
  );
}
