/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Check, ChevronDown } from "lucide-react";
import {
  Children,
  Fragment,
  isValidElement,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { DropdownMenu, DropdownMenuDivider } from "./DropdownMenu";

export interface SelectOption {
  value: string;
  label: ReactNode;
  textLabel?: string;
  disabled?: boolean;
  group?: string;
}

export interface SelectChangeEvent {
  target: { value: string };
  currentTarget: { value: string };
}

export interface SelectProps {
  value?: string;
  defaultValue?: string;
  options?: readonly SelectOption[];
  children?: ReactNode;
  onValueChange?: (value: string) => void;
  onChange?: (event: SelectChangeEvent) => void;
  disabled?: boolean;
  id?: string;
  className?: string;
  style?: CSSProperties;
  title?: string;
  placeholder?: string;
  align?: "left" | "right";
  preferredPosition?: "above" | "below" | "auto";
  maxHeight?: number;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "data-testid"?: string;
}

function extractText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return "";
}

function parseOptionsFromChildren(children: ReactNode): SelectOption[] {
  const result: SelectOption[] = [];

  const visit = (node: ReactNode, group?: string) => {
    Children.forEach(node, (child) => {
      if (!isValidElement(child)) return;
      if (child.type === Fragment) {
        visit((child as ReactElement<{ children?: ReactNode }>).props.children, group);
        return;
      }
      if (child.type === "optgroup") {
        const props = (child as ReactElement<{ label?: string; children?: ReactNode }>).props;
        visit(props.children, props.label);
        return;
      }
      if (child.type === "option") {
        const props = (
          child as ReactElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>
        ).props;
        const text = extractText(props.children);
        const rawValue = props.value !== undefined ? String(props.value) : text;
        result.push({
          value: rawValue,
          label: props.children ?? text,
          textLabel: text,
          disabled: Boolean(props.disabled),
          group,
        });
      }
    });
  };

  visit(children);
  return result;
}

/**
 * Unified custom Select component backed by `DropdownMenu` and `dropdown.css`.
 * Matches the ModelSelector menu styling (rounded corners, subtle trigger gap, keyboard navigation).
 */
export function Select({
  value,
  defaultValue,
  options,
  children,
  onValueChange,
  onChange,
  disabled = false,
  id,
  className,
  style,
  title,
  placeholder,
  align = "right",
  preferredPosition = "auto",
  maxHeight = 260,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "data-testid": dataTestId,
}: SelectProps) {
  const baseId = useId();
  const listboxId = `${baseId}-listbox`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue ?? "");
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const typeaheadRef = useRef({ query: "", timer: null as ReturnType<typeof setTimeout> | null });

  const resolvedOptions = useMemo<SelectOption[]>(() => {
    if (options) {
      return options.map((opt) => ({
        ...opt,
        textLabel: opt.textLabel ?? extractText(opt.label),
      }));
    }
    return parseOptionsFromChildren(children);
  }, [options, children]);

  const currentValue = value !== undefined ? value : uncontrolledValue;
  const selectedIndex = resolvedOptions.findIndex((opt) => opt.value === currentValue);
  const selectedOption =
    selectedIndex >= 0
      ? resolvedOptions[selectedIndex]
      : placeholder !== undefined
        ? undefined
        : resolvedOptions[0];

  useEffect(() => {
    if (!open) return;
    const initialIdx =
      selectedIndex >= 0 && !resolvedOptions[selectedIndex]?.disabled
        ? selectedIndex
        : resolvedOptions.findIndex((opt) => !opt.disabled);
    setHighlightedIndex(initialIdx);
    const raf = requestAnimationFrame(() => {
      menuRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(raf);
  }, [open, selectedIndex, resolvedOptions]);

  useEffect(() => {
    const typeahead = typeaheadRef.current;
    return () => {
      if (typeahead.timer) clearTimeout(typeahead.timer);
    };
  }, []);

  const commitValue = (nextValue: string) => {
    if (value === undefined) {
      setUncontrolledValue(nextValue);
    }
    onValueChange?.(nextValue);
    onChange?.({
      target: { value: nextValue },
      currentTarget: { value: nextValue },
    });
    setOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const moveHighlight = (delta: 1 | -1) => {
    if (resolvedOptions.length === 0) return;
    let next = highlightedIndex;
    for (let step = 0; step < resolvedOptions.length; step++) {
      next = (next + delta + resolvedOptions.length) % resolvedOptions.length;
      if (!resolvedOptions[next]?.disabled) {
        setHighlightedIndex(next);
        return;
      }
    }
  };

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveHighlight(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveHighlight(-1);
    } else if (event.key === "Home") {
      event.preventDefault();
      const first = resolvedOptions.findIndex((opt) => !opt.disabled);
      if (first >= 0) setHighlightedIndex(first);
    } else if (event.key === "End") {
      event.preventDefault();
      for (let i = resolvedOptions.length - 1; i >= 0; i--) {
        if (!resolvedOptions[i].disabled) {
          setHighlightedIndex(i);
          break;
        }
      }
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const target = resolvedOptions[highlightedIndex];
      if (target && !target.disabled) {
        commitValue(target.value);
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const state = typeaheadRef.current;
      state.query += event.key.toLowerCase();
      if (state.timer) clearTimeout(state.timer);
      state.timer = setTimeout(() => {
        state.query = "";
      }, 450);
      const match = resolvedOptions.findIndex(
        (opt) => !opt.disabled && (opt.textLabel ?? "").toLowerCase().startsWith(state.query),
      );
      if (match >= 0) setHighlightedIndex(match);
    }
  };

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
    }
  };

  const triggerClasses = [
    "app-select__trigger",
    className && className !== "settings-select" ? className : "",
    open ? "app-select__trigger--open" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <DropdownMenu
      open={open && !disabled}
      onOpenChange={(nextOpen) => {
        if (!disabled) setOpen(nextOpen);
      }}
      onClose={() => setOpen(false)}
      align={align}
      preferredPosition={preferredPosition}
      maxHeight={maxHeight}
      role="listbox"
      id={listboxId}
      ariaLabel={ariaLabel}
      ariaLabelledBy={ariaLabelledBy}
      ariaActiveDescendant={highlightedIndex >= 0 ? `${listboxId}-opt-${highlightedIndex}` : undefined}
      tabIndex={-1}
      menuRef={menuRef}
      onKeyDown={handleMenuKeyDown}
      className="app-select__menu"
      trigger={
        <button
          ref={triggerRef}
          id={id}
          type="button"
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={open && !disabled}
          aria-controls={listboxId}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          data-testid={dataTestId}
          data-value={currentValue}
          disabled={disabled}
          title={title}
          style={style}
          className={triggerClasses}
          onKeyDown={handleTriggerKeyDown}
        >
          <span className="app-select__value">
            {selectedOption?.label ?? placeholder ?? ""}
          </span>
          <ChevronDown size={12} strokeWidth={1.75} className="app-select__arrow" aria-hidden="true" />
        </button>
      }
    >
      {resolvedOptions.length === 0 ? (
        <div className="app-dropdown__empty">No options available</div>
      ) : (
        resolvedOptions.map((opt, index) => {
          const isSelected = opt.value === currentValue;
          const isHighlighted = index === highlightedIndex;
          const prevGroup = index > 0 ? resolvedOptions[index - 1].group : undefined;
          const showGroupHeader = Boolean(opt.group && opt.group !== prevGroup);

          return (
            <Fragment key={`${opt.value}:${index}`}>
              {showGroupHeader && (
                <>
                  {index > 0 && <DropdownMenuDivider />}
                  <div className="app-select__group-label" role="presentation">
                    {opt.group}
                  </div>
                </>
              )}
              <button
                type="button"
                id={`${listboxId}-opt-${index}`}
                role="option"
                aria-selected={isSelected}
                disabled={opt.disabled}
                className={
                  "app-dropdown__item app-select__option" +
                  (isHighlighted ? " app-dropdown__item--active" : "") +
                  (isSelected ? " app-select__option--selected" : "")
                }
                onMouseEnter={() => {
                  if (!opt.disabled) setHighlightedIndex(index);
                }}
                onClick={() => {
                  if (!opt.disabled) commitValue(opt.value);
                }}
              >
                <span className="app-dropdown__item-label">{opt.label}</span>
                {isSelected && (
                  <Check size={12} strokeWidth={2} className="app-select__check" aria-hidden="true" />
                )}
              </button>
            </Fragment>
          );
        })
      )}
    </DropdownMenu>
  );
}
