/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ElementType, ReactNode } from "react";
import { Pencil } from "lucide-react";
import { useKeybindingLabel } from "./index";
import { KeybindingRecorder } from "./KeybindingRecorder";

export interface CommandMenuItemProps {
  commandId: string;
  label: string;
  icon?: ReactNode;
  trailingIndicator?: ReactNode;
  role?: "menuitem" | "menuitemcheckbox" | "option";
  ariaChecked?: boolean;
  ariaSelected?: boolean;
  disabled?: boolean;
  className?: string;
  dataTestId?: string;
  recording: boolean;
  onStartRecord: () => void;
  onStopRecord: () => void;
  onSelect: () => void;
  buttonRef?: (el: HTMLButtonElement | null) => void;
  ActionElement?: ElementType;
  actionProps?: Record<string, unknown>;
  renderShortcut?: (label: string) => ReactNode;
  shortcutTestId?: string;
}

export function CommandMenuItem({
  commandId,
  label,
  icon,
  trailingIndicator,
  role = "menuitem",
  ariaChecked,
  ariaSelected,
  disabled = false,
  className,
  dataTestId,
  recording,
  onStartRecord,
  onStopRecord,
  onSelect,
  buttonRef,
  ActionElement,
  actionProps,
  renderShortcut,
}: CommandMenuItemProps) {
  const shortcutLabel = useKeybindingLabel(commandId);

  if (recording) {
    return (
      <div
        className={"app-dropdown__cmd-row app-dropdown__cmd-row--recording" + (className ? ` ${className}` : "")}
        data-recording="true"
      >
        <div className="app-dropdown__cmd-recording-header">
          {icon !== undefined && (
            <span className="app-dropdown__item-icon" aria-hidden="true">
              {icon}
            </span>
          )}
          <span className="app-dropdown__item-label">{label}</span>
        </div>
        <KeybindingRecorder
          compact
          commandId={commandId}
          commandTitle={label}
          onSaved={onStopRecord}
          onCancel={onStopRecord}
        />
      </div>
    );
  }

  const shortcutNode = shortcutLabel
    ? renderShortcut
      ? renderShortcut(shortcutLabel)
      : <kbd className="app-dropdown__item-shortcut">{shortcutLabel}</kbd>
    : trailingIndicator
      ? null
      : <span className="app-dropdown__item-shortcut app-dropdown__item-shortcut--empty" aria-hidden="true" />;

  const actionContent = (
    <>
      {icon !== undefined && (
        <span className="app-dropdown__item-icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="app-dropdown__item-label">{label}</span>
      {shortcutNode}
      {trailingIndicator}
    </>
  );

  return (
    <div className="app-dropdown__cmd-row">
      {ActionElement ? (
        <ActionElement
          className={"app-dropdown__item app-dropdown__cmd-action" + (className ? ` ${className}` : "")}
          disabled={disabled}
          data-testid={dataTestId}
          onSelect={onSelect}
          {...actionProps}
        >
          {actionContent}
        </ActionElement>
      ) : (
        <button
          ref={buttonRef}
          type="button"
          role={role}
          aria-checked={role === "menuitemcheckbox" ? ariaChecked : undefined}
          aria-selected={role === "option" ? ariaSelected : undefined}
          disabled={disabled}
          className={"app-dropdown__item app-dropdown__cmd-action" + (className ? ` ${className}` : "")}
          data-testid={dataTestId}
          onClick={onSelect}
          {...actionProps}
        >
          {actionContent}
        </button>
      )}
      <button
        type="button"
        tabIndex={-1}
        className="app-dropdown__cmd-edit"
        aria-label={`Change keybinding for ${label}`}
        title="Change Keybinding"
        data-testid={dataTestId ? `${dataTestId}-edit-keybinding` : `menu-edit-${commandId}`}
        onMouseDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onStartRecord();
        }}
      >
        <Pencil size={12} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  );
}
