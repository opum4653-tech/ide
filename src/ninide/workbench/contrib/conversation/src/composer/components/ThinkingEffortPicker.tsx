/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useId, useState, type KeyboardEvent } from "react";
import { Brain, Check } from "lucide-react";
import { DropdownMenu } from "@ninide/ui-primitives";
import { ChevronDownIcon } from "@ninide/ui-primitives/icons";
import type { ThinkingLevel } from "@ninide/ui-workbench";

const THINKING_TIERS: ReadonlyArray<{ id: ThinkingLevel; label: string; hint: string }> = [
  { id: "off", label: "Off", hint: "No reasoning tokens" },
  { id: "minimal", label: "Minimal", hint: "Fastest light reasoning" },
  { id: "low", label: "Low", hint: "Brief reasoning" },
  { id: "medium", label: "Medium", hint: "Balanced reasoning" },
  { id: "high", label: "High", hint: "Deep reasoning" },
  { id: "xhigh", label: "Extra High", hint: "Maximum reasoning effort" },
];

export interface ThinkingEffortPickerProps {
  level: ThinkingLevel;
  disabled?: boolean;
  onChange: (level: ThinkingLevel) => void;
}

export function ThinkingEffortPicker({ level, disabled = false, onChange }: ThinkingEffortPickerProps) {
  const id = useId();
  const menuId = `${id}-thinking-menu`;
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(() =>
    Math.max(0, THINKING_TIERS.findIndex((t) => t.id === level)),
  );

  const current = THINKING_TIERS.find((t) => t.id === level) ?? THINKING_TIERS[3]!;

  const selectTier = (next: ThinkingLevel) => {
    onChange(next);
    setOpen(false);
  };

  const onMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % THINKING_TIERS.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (i <= 0 ? THINKING_TIERS.length - 1 : i - 1));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const picked = THINKING_TIERS[activeIndex];
      if (picked) selectTier(picked.id);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(nextOpen) => {
        if (disabled) return;
        setOpen(nextOpen);
        if (nextOpen) {
          setActiveIndex(Math.max(0, THINKING_TIERS.findIndex((t) => t.id === level)));
        }
      }}
      onClose={() => setOpen(false)}
      preferredPosition="above"
      align="right"
      role="listbox"
      id={menuId}
      ariaLabel="Thinking effort level"
      onKeyDown={onMenuKeyDown}
      trigger={
        <button
          type="button"
          className="wb-composer__model"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          title={`Thinking effort: ${current.label} (${current.hint})`}
          data-testid="thinking-effort-picker"
          onClick={(e) => {
            e.stopPropagation();
            if (!disabled) setOpen((v) => !v);
          }}
        >
          <Brain size={13} strokeWidth={1.75} aria-hidden="true" />
          <span>{current.label}</span>
          <ChevronDownIcon size="sm" />
        </button>
      }
    >
      {THINKING_TIERS.map((tier, idx) => {
        const selected = tier.id === current.id;
        const active = idx === activeIndex;
        return (
          <button
            key={tier.id}
            type="button"
            role="option"
            aria-selected={selected}
            className={
              "ninide-dropdown__item" +
              (active ? " is-active" : "") +
              (selected ? " is-selected" : "")
            }
            data-testid={`thinking-tier-${tier.id}`}
            onMouseEnter={() => setActiveIndex(idx)}
            onClick={(e) => {
              e.stopPropagation();
              selectTier(tier.id);
            }}
          >
            <span className="ninide-dropdown__item-label">{tier.label}</span>
            <span className="ninide-dropdown__item-meta">{tier.hint}</span>
            {selected && <Check size={13} strokeWidth={2} aria-hidden="true" />}
          </button>
        );
      })}
    </DropdownMenu>
  );
}
