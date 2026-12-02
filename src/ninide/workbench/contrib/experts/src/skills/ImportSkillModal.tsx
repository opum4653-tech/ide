/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useRef, useState } from "react";
import { openOne } from "@ninide/platform/electron-api";
import { XCloseIcon, FolderOpenIcon } from "@ninide/ui-primitives/icons";
import { skillsAdd } from "@ninide/ui-contract/pi-client";

export function ImportSkillModal({
  onClose, onToast, onInstalled,
}: {
  onClose: () => void;
  onToast?: (m: string) => void;
  onInstalled?: () => void;
}) {
  const [dragging, setDragging] = useState(false);
  const [autoInstall, setAutoInstall] = useState(true);
  const [busy, setBusy] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);

  const install = async (path: string) => {
    setBusy(true);
    try {
      await skillsAdd(path);
      onToast?.(`Imported skill: ${path.split(/[\\/]/).pop()}`);
      onInstalled?.();
      onClose();
    } catch (e) {
      onToast?.(`Could not import skill: ${String(e).replace(/^Error:\s*/, "")}. Extract ZIP files into a folder containing SKILL.md first.`);
    } finally {
      setBusy(false);
    }
  };

  const pickFile = async () => {
    try {
      const sel = await openOne({
        multiple: false,
        title: "Choose a skill file (SKILL.md or .zip)",
        filters: [{ name: "Skill", extensions: ["md", "zip"] }],
      });
      if (sel) await install(sel);
    } catch {   }
  };

  const pickFolder = async () => {
    try {
      const sel = await openOne({ directory: true, multiple: false, title: "Choose a skill folder" });
      if (sel) await install(sel);
    } catch {   }
  };

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
     
    const files = Array.from(e.dataTransfer.files) as (File & { path?: string })[];
    const p = files[0]?.path;
    if (p) await install(p);
    else onToast?.("Could not read the dropped file path. Choose the file instead.");
  };

  return (
    <div className="modal-overlay sk-import-overlay" ref={overlayRef} role="presentation"
      onClick={(e) => { if (e.target === overlayRef.current) onClose(); }}>
      <div className="sk-import">
        <div className="sk-import-head">
          <h3>Import skill</h3>
          <button type="button" className="sk-import-close" onClick={onClose}>
            <XCloseIcon size="md" />
          </button>
        </div>
        <div className="sk-import-body">
          <button
            type="button"
            className={`sk-drop${dragging ? " sk-drop--drag" : ""}${busy ? " sk-drop--busy" : ""}`}
            onClick={pickFile}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <FolderOpenIcon size="xl" className="sk-drop-icon" />
            <div className="sk-drop-title">{dragging ? "Drop to import" : busy ? "Importing…" : "Drag a file here or click to browse"}</div>
          </button>
          <button type="button" className="sk-import-folder" onClick={pickFolder}>
            Or choose a folder containing SKILL.md
          </button>

          <label className="sk-import-check">
            <input type="checkbox" checked={autoInstall}
              onChange={(e) => setAutoInstall(e.target.checked)} />
            <span>Automatically install low-risk skills</span>
          </label>

          <div className="sk-import-req">
            <div className="sk-import-req-title">File requirements</div>
            <ul className="sk-import-req-list">
              <li>Folders and ZIP archives must contain SKILL.md</li>
              <li>Markdown files must include the skill name and description in YAML frontmatter</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
