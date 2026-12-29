/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronsUpDown } from "lucide-react";
import {
  Children,
  Fragment,
  isValidElement,
  useMemo,
  useState,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from "react";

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

const EMPTY_VALUE_SENTINEL = "__app_select_empty__";

function encodeValue(raw: string): string {
  return raw === "" ? EMPTY_VALUE_SENTINEL : raw;
}

function decodeValue(encoded: string): string {
  return encoded === EMPTY_VALUE_SENTINEL ? "" : encoded;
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

interface GroupedOptions {
  group: string | undefined;
  items: SelectOption[];
}

function groupOptions(options: SelectOption[]): GroupedOptions[] {
  const groups: GroupedOptions[] = [];
  for (const opt of options) {
    const last = groups[groups.length - 1];
    if (last && last.group === opt.group) {
      last.items.push(opt);
    } else {
      groups.push({ group: opt.group, items: [opt] });
    }
  }
  return groups;
}

/**
 * Unified Select component backed directly by `@radix-ui/react-select` and styled via `dropdown.css`.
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
  const [open, setOpen] = useState(false);

  const resolvedOptions = useMemo<SelectOption[]>(() => {
    if (options) {
      return options.map((opt) => ({
        ...opt,
        textLabel: opt.textLabel ?? extractText(opt.label),
      }));
    }
    return parseOptionsFromChildren(children);
  }, [options, children]);

  const grouped = useMemo(() => groupOptions(resolvedOptions), [resolvedOptions]);

  const encodedValue = value !== undefined ? encodeValue(value) : undefined;
  const encodedDefaultValue =
    defaultValue !== undefined ? encodeValue(defaultValue) : undefined;

  const currentValue = value !== undefined ? value : (defaultValue ?? "");

  const handleValueChange = (encodedNext: string) => {
    const nextValue = decodeValue(encodedNext);
    onValueChange?.(nextValue);
    onChange?.({
      target: { value: nextValue },
      currentTarget: { value: nextValue },
    });
  };

  const triggerClasses = [
    "app-select__trigger",
    className && className !== "settings-select" ? className : "",
    open ? "app-select__trigger--open" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <SelectPrimitive.Root
      open={open && !disabled}
      onOpenChange={(nextOpen) => {
        if (!disabled) setOpen(nextOpen);
      }}
      value={encodedValue}
      defaultValue={encodedDefaultValue}
      onValueChange={handleValueChange}
      disabled={disabled}
    >
      <SelectPrimitive.Trigger
        id={id}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        data-testid={dataTestId}
        data-value={currentValue}
        title={title}
        style={style}
        className={triggerClasses}
      >
        <span className="app-select__value">
          <SelectPrimitive.Value placeholder={placeholder ?? ""} />
        </span>
        <SelectPrimitive.Icon asChild>
          <ChevronsUpDown size={13} strokeWidth={1.75} className="app-select__arrow" aria-hidden="true" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>

      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          side={preferredPosition === "above" ? "top" : "bottom"}
          align={align === "right" ? "end" : "start"}
          sideOffset={6}
          collisionPadding={{ top: 8, right: 8, bottom: 38, left: 8 }}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          className="app-dropdown dropdown-menu app-select__menu"
          style={{
            maxHeight: `min(var(--radix-select-content-available-height, ${maxHeight}px), ${maxHeight}px)`,
          }}
        >
          <SelectPrimitive.Viewport>
            {resolvedOptions.length === 0 ? (
              <div className="app-dropdown__empty">No options available</div>
            ) : (
              grouped.map((section, groupIdx) => {
                const items = section.items.map((opt, itemIdx) => (
                  <SelectPrimitive.Item
                    key={`${opt.value}:${groupIdx}:${itemIdx}`}
                    value={encodeValue(opt.value)}
                    disabled={opt.disabled}
                    textValue={opt.textLabel}
                    className="app-dropdown__item app-select__option"
                  >
                    <span className="app-dropdown__item-label">
                      <SelectPrimitive.ItemText>{opt.label}</SelectPrimitive.ItemText>
                    </span>
                    <SelectPrimitive.ItemIndicator asChild>
                      <Check size={15} strokeWidth={2} className="app-select__check" aria-hidden="true" />
                    </SelectPrimitive.ItemIndicator>
                  </SelectPrimitive.Item>
                ));

                if (section.group) {
                  return (
                    <SelectPrimitive.Group key={`group:${section.group}:${groupIdx}`}>
                      {groupIdx > 0 && (
                        <SelectPrimitive.Separator className="app-dropdown__divider" />
                      )}
                      <SelectPrimitive.Label className="app-select__group-label">
                        {section.group}
                      </SelectPrimitive.Label>
                      {items}
                    </SelectPrimitive.Group>
                  );
                }

                return <Fragment key={`flat:${groupIdx}`}>{items}</Fragment>;
              })
            )}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
