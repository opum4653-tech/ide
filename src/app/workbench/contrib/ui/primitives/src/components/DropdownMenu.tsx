/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as RadixDropdownMenu from "@radix-ui/react-dropdown-menu";
import * as Popover from "@radix-ui/react-popover";
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";

export interface DropdownMenuProps {
  open: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: ReactNode;
  anchorRef?: RefObject<HTMLElement | null>;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  preferredPosition?: "above" | "below" | "left" | "right" | "auto";
  align?: "left" | "right";
  maxHeight?: number;
  role?: string;
  id?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  ariaActiveDescendant?: string;
  tabIndex?: number;
  disableCloseOnEscape?: boolean;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  menuRef?: RefObject<HTMLDivElement | null>;
  subMenuRef?: RefObject<HTMLElement | null>;
  repositionDeps?: readonly unknown[];
}

interface AnchorRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const MENU_ITEM_SELECTOR =
  '[role="menuitem"]:not([disabled]):not([aria-disabled="true"]), ' +
  '[role="menuitemcheckbox"]:not([disabled]):not([aria-disabled="true"]), ' +
  '[role="menuitemradio"]:not([disabled]):not([aria-disabled="true"])';

function getEnabledMenuItems(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return Array.from(container.querySelectorAll<HTMLElement>(MENU_ITEM_SELECTOR));
}

function focusMenuItem(
  container: HTMLElement | null,
  target: "first" | "last" | "next" | "prev",
): void {
  const items = getEnabledMenuItems(container);
  if (items.length === 0) {
    container?.focus();
    return;
  }
  const active = document.activeElement as HTMLElement | null;
  const idx = active ? items.indexOf(active) : -1;
  let nextIdx = 0;
  if (target === "first") nextIdx = 0;
  else if (target === "last") nextIdx = items.length - 1;
  else if (target === "next") nextIdx = idx < 0 ? 0 : (idx + 1) % items.length;
  else nextIdx = idx < 0 ? items.length - 1 : (idx - 1 + items.length) % items.length;
  items[nextIdx]?.focus();
}

export function DropdownMenu({
  open,
  onOpenChange,
  trigger,
  anchorRef,
  onClose,
  children,
  className,
  preferredPosition = "auto",
  align = "left",
  maxHeight = 320,
  role = "menu",
  id,
  ariaLabel,
  ariaLabelledBy,
  ariaActiveDescendant,
  tabIndex,
  disableCloseOnEscape = false,
  onKeyDown,
  menuRef,
  subMenuRef,
}: DropdownMenuProps) {
  const [rect, setRect] = useState<AnchorRect | null>(null);
  const internalMenuRef = useRef<HTMLDivElement | null>(null);
  const handleBuiltinMenuFocus = role === "menu" && !onKeyDown;

  const setMergedMenuRef = useCallback(
    (node: HTMLDivElement | null) => {
      internalMenuRef.current = node;
      if (menuRef && "current" in menuRef) {
        (menuRef as { current: HTMLDivElement | null }).current = node;
      }
    },
    [menuRef],
  );

  const handleContentKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (onKeyDown) {
        onKeyDown(event);
        return;
      }
      if (!handleBuiltinMenuFocus || event.defaultPrevented) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        focusMenuItem(internalMenuRef.current, "next");
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        focusMenuItem(internalMenuRef.current, "prev");
      } else if (event.key === "Home") {
        event.preventDefault();
        focusMenuItem(internalMenuRef.current, "first");
      } else if (event.key === "End") {
        event.preventDefault();
        focusMenuItem(internalMenuRef.current, "last");
      }
    },
    [handleBuiltinMenuFocus, onKeyDown],
  );

  useLayoutEffect(() => {
    if (trigger || !open) {
      setRect(null);
      return;
    }
    const update = () => {
      const el = anchorRef?.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      setRect({ left: r.left, top: r.top, width: r.width, height: r.height });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [trigger, open, anchorRef]);

  return (
    <Popover.Root
      open={open}
      onOpenChange={(nextOpen) => {
        onOpenChange?.(nextOpen);
        if (!nextOpen) onClose();
      }}
    >
      {trigger ? (
        <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      ) : (
        rect && (
          <Popover.Anchor asChild>
            <span
              aria-hidden="true"
              style={{
                position: "fixed",
                left: rect.left,
                top: rect.top,
                width: rect.width,
                height: rect.height,
                pointerEvents: "none",
              }}
            />
          </Popover.Anchor>
        )
      )}
      {(trigger || rect) && (
        <Popover.Portal>
        <Popover.Content
          id={id}
          ref={setMergedMenuRef}
          className={
            "app-dropdown dropdown-menu" + (className ? ` ${className}` : "")
          }
          role={role}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          aria-activedescendant={ariaActiveDescendant}
          tabIndex={tabIndex ?? (handleBuiltinMenuFocus ? -1 : undefined)}
          onKeyDown={handleContentKeyDown}
          side={
            preferredPosition === "above"
              ? "top"
              : preferredPosition === "left"
                ? "left"
                : preferredPosition === "right"
                  ? "right"
                  : "bottom"
          }
          align={align === "right" ? "end" : "start"}
          sideOffset={6}
          collisionPadding={{ top: 8, right: 8, bottom: 38, left: 8 }}
          avoidCollisions
          onOpenAutoFocus={(event) => {
            if (handleBuiltinMenuFocus) {
              event.preventDefault();
              focusMenuItem(internalMenuRef.current, "first");
              return;
            }
            if (tabIndex === undefined) event.preventDefault();
          }}
          onEscapeKeyDown={(event) => {
            if (disableCloseOnEscape) {
              event.preventDefault();
              return;
            }
            onClose();
          }}
          onPointerDownOutside={(event) => {
            const target = event.target;
            if (
              target instanceof Node &&
              (anchorRef?.current?.contains(target) || subMenuRef?.current?.contains(target))
            ) {
              event.preventDefault();
            }
          }}
          onFocusOutside={(event) => {
            const target = event.target;
            if (
              target instanceof Node &&
              (anchorRef?.current?.contains(target) || subMenuRef?.current?.contains(target))
            ) {
              event.preventDefault();
            }
          }}
          onInteractOutside={(event) => {
            const target = event.target;
            if (
              target instanceof Node &&
              (anchorRef?.current?.contains(target) || subMenuRef?.current?.contains(target))
            ) {
              event.preventDefault();
            }
          }}
          style={{
            maxHeight: `min(var(--radix-popover-content-available-height, ${maxHeight}px), ${maxHeight}px)`,
          }}
        >
          {children}
        </Popover.Content>
        </Popover.Portal>
      )}
    </Popover.Root>
  );
}

export function DropdownMenuDivider() {
  return <div className="app-dropdown__divider" role="separator" />;
}

export const Menu = RadixDropdownMenu.Root;
export const MenuTrigger = RadixDropdownMenu.Trigger;
export const MenuPortal = RadixDropdownMenu.Portal;
export const MenuContent = RadixDropdownMenu.Content;
export const MenuGroup = RadixDropdownMenu.Group;
export const MenuLabel = RadixDropdownMenu.Label;
export const MenuItem = RadixDropdownMenu.Item;
export const MenuCheckboxItem = RadixDropdownMenu.CheckboxItem;
export const MenuRadioGroup = RadixDropdownMenu.RadioGroup;
export const MenuRadioItem = RadixDropdownMenu.RadioItem;
export const MenuItemIndicator = RadixDropdownMenu.ItemIndicator;
export const MenuSeparator = RadixDropdownMenu.Separator;
export const MenuSub = RadixDropdownMenu.Sub;
export const MenuSubTrigger = RadixDropdownMenu.SubTrigger;
export const MenuSubContent = RadixDropdownMenu.SubContent;
