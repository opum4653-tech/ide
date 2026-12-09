/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";
import { EditToolIcon } from "@app/ui-primitives/icons";
import { product } from "@app/product";
import { TopbarStatusChip, type TopbarStatusTone } from "./TopbarStatusChip";

export function TopbarTitle({
  title,
  onRename,
  appVersion,
  status,
  detail,
  breadcrumb,
  editable = true,
}: {
  title: string;
  onRename: (newTitle: string) => Promise<void>;

  editable?: boolean;

  appVersion?: string;
   
  status?: TopbarStatusTone;
   
  detail?: string;
   
  breadcrumb?: string[];
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(title);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) setValue(title);
  }, [title, editing]);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const startEdit = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      if (!title) return;
      setValue(title);
      setEditing(true);
    },
    [title],
  );

  const commit = useCallback(async () => {
    setEditing(false);
    const trimmed = value.trim();
    if (trimmed && trimmed !== title) {
      try {
        await onRename(trimmed);
      } catch {
        setValue(title);  
      }
    }
  }, [value, title, onRename]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        void commit();
      } else if (e.key === "Escape") {
        setEditing(false);
        setValue(title);
      }
    },
    [commit, title],
  );

  if (editing) {
    return (
      <input
        ref={inputRef}
        type="text"
        className="main-topbar__title-input"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={handleKeyDown}
        onClick={(e) => e.stopPropagation()}
      />
    );
  }

  return (
    <span className="main-topbar__title-area">
      <TopbarBreadcrumb segments={breadcrumb} />
      <span className="main-topbar__title" title={title || "Untitled Session"}>
        {title || "Untitled Session"}
      </span>
      {title && editable && (
        <button
          className="main-topbar__title-edit"
          type="button"
          aria-label="Edit Title"
          title="Edit Title"
          onClick={startEdit}
        >
          <EditToolIcon size="sm" />
        </button>
      )}
      {status && <TopbarStatusChip tone={status} label={statusLabel(status)} detail={detail} />}
      {appVersion && (
        <span className="wb-sr-only" aria-label={`${product.nameShort} version ${appVersion}`}>
          v{appVersion}
        </span>
      )}
    </span>
  );
}

const STATUS_LABEL: Record<TopbarStatusTone, string> = {
  ready: "Ready",
  working: "Generating",
  paused: "Paused",
  offline: "Offline",
  error: "Error",
};

function statusLabel(tone: TopbarStatusTone): string {
  return STATUS_LABEL[tone] ?? tone;
}

function TopbarBreadcrumb({ segments }: { segments?: string[] }) {
  const parts = (segments ?? []).filter((s) => s && s.trim().length > 0);
  if (parts.length === 0) return null;
  const shown = parts.length > 3 ? [parts[0], "…", parts[parts.length - 1]] : parts;

  return (
    <nav className="main-topbar__breadcrumb" aria-label="Breadcrumb">
      {shown.map((part, i) => {
        const isLast = i === shown.length - 1;
        return (
          <span key={`${part}-${i}`} className="main-topbar__breadcrumb-part">
            {i > 0 && (
              <span className="main-topbar__breadcrumb-sep" aria-hidden>
                /
              </span>
            )}
            <span
              className="main-topbar__breadcrumb-label"
              aria-current={isLast ? "page" : undefined}
              title={part}
            >
              {part}
            </span>
          </span>
        );
      })}
    </nav>
  );
}
