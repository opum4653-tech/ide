/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as Popover from "@radix-ui/react-popover";
import {
  useLayoutEffect,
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
  preferredPosition?: "above" | "below" | "auto";
  align?: "left" | "right";
  maxHeight?: number;
  role?: string;
  id?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  ariaActiveDescendant?: string;
  tabIndex?: number;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  menuRef?: RefObject<HTMLDivElement | null>;
  repositionDeps?: readonly unknown[];
}

interface AnchorRect {
  left: number;
  top: number;
  width: number;
  height: number;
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
  onKeyDown,
  menuRef,
}: DropdownMenuProps) {
  const [rect, setRect] = useState<AnchorRect | null>(null);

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
      <Popover.Portal>
        <Popover.Content
          id={id}
          ref={menuRef as import("react").Ref<HTMLDivElement> | undefined}
          className={
            "ninide-dropdown dropdown-menu" + (className ? ` ${className}` : "")
          }
          role={role}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          aria-activedescendant={ariaActiveDescendant}
          tabIndex={tabIndex}
          onKeyDown={onKeyDown}
          side={preferredPosition === "above" ? "top" : "bottom"}
          align={align === "right" ? "end" : "start"}
          sideOffset={6}
          collisionPadding={{ top: 8, right: 8, bottom: 38, left: 8 }}
          avoidCollisions
          onOpenAutoFocus={(event) => {
            if (tabIndex === undefined) event.preventDefault();
          }}
          onEscapeKeyDown={() => onClose()}
          onPointerDownOutside={(event) => {
            const target = event.target;
            if (target instanceof Node && anchorRef?.current?.contains(target)) {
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
    </Popover.Root>
  );
}

export function DropdownMenuDivider() {
  return <div className="ninide-dropdown__divider" role="separator" />;
}
