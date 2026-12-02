/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useRef, useState } from "react";
import { Skeleton } from "@ninide/ui-primitives";
import type { SkillItem, SkillInfo } from "@ninide/shared-types";
import { parseSkillFrontmatter, skillsCatalogReadSkill, skillsAdd } from "@ninide/ui-contract/pi-client";
import { useFrontmatter } from "@ninide/ui-shared";
import { Markdown } from "@ninide/ui-markdown";
import { ConnectorIcon } from "../shared/components/ConnectorIcon";
import { LetterAvatar } from "../shared/components/LetterAvatar";
import {
  ChevronLeftIcon, AddIcon, CheckIcon, FileTextIcon, Code2Icon,
} from "@ninide/ui-primitives/icons";
import { englishIdentifier, englishText } from "../shared/controller/englishText";

interface Props {
  skill: SkillItem;
  onClose: () => void;
   
  installed?: SkillInfo[];
  onInstalled?: () => void;
  onToast?: (m: string) => void;
  root?: string;
}

export function SkillDetailModal({ skill, installed = [], onClose, onInstalled, onToast, root }: Props) {
  const [mode, setMode] = useState<"preview" | "code">("preview");
  const [rawMd, setRawMd] = useState("");
  const [loading, setLoading] = useState(true);
  const [installing, setInstalling] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let disposed = false;
    setLoading(true);
    setRawMd("");
    skillsCatalogReadSkill(skill.sourceDir, root)
      .then((txt) => { if (!disposed) setRawMd(txt); })
      .catch(() => { if (!disposed) setRawMd(""); })
      .finally(() => { if (!disposed) setLoading(false); });
    return () => { disposed = true; };
  }, [skill.sourceDir, root]);

  const { meta, body } = useFrontmatter(rawMd, { parse: parseSkillFrontmatter });

  const installedEntry = useMemo(
    () => installed.find((s) => (s.displayName || s.name).toLowerCase() === skill.name.toLowerCase()
      || s.name.toLowerCase() === skill.id.toLowerCase()),
    [installed, skill.name, skill.id],
  );

  const handleInstall = async () => {
    if (installing || installedEntry) return;
    setInstalling(true);
    try {
      await skillsAdd(skill.sourceDir);
      onToast?.(`Imported skill "${englishText(skill.name, englishIdentifier(skill.id, "Skill"))}"`);
      onInstalled?.();
    } catch (e) {
      onToast?.(`Could not import skill: ${String(e).replace(/^Error:\s*/, "")}`);
    } finally {
      setInstalling(false);
    }
  };

  const displayName = englishText(meta.name || skill.name, englishIdentifier(skill.id, "Skill"));
  const description = englishText(skill.descEn || skill.desc || meta.description_en || meta.description, "");

  return (
    <div className="sk-detail-overlay" ref={overlayRef} role="presentation"
      onClick={(e) => { if (e.target === overlayRef.current) onClose(); }}>
      <div className="sk-detail">
        {null}
        <div className="sk-detail-bar">
          <button type="button" className="um-back" onClick={onClose}>
            <ChevronLeftIcon size="sm" /><span>Skills</span>
          </button>
        </div>

        <div className="sk-detail-scroll">
          {null}
          <div className="sk-detail-header">
            {skill.iconLocal ? (
              <ConnectorIcon local={skill.iconLocal} name={displayName} size={56} shape="square" root={root} />
            ) : (
              <LetterAvatar name={displayName} size={56} shape="square" />
            )}
            <div className="sk-detail-headinfo">
              <h2 className="sk-detail-title">{displayName}</h2>
              {description && <p className="sk-detail-sub">{description}</p>}
              <div className="sk-detail-actions">
                {installedEntry ? (
                  <>
                    <span className="sk-detail-installed">
                      <CheckIcon size="sm" /><span>Installed</span>
                    </span>
                    <label className="sk-toggle" title={installedEntry.enabled ? "Enabled" : "Disabled"}>
                      <input type="checkbox" checked={installedEntry.enabled} readOnly
                        aria-label={`${displayName} enabled state`} />
                      <span className="sk-toggle-track"><span className="sk-toggle-thumb" /></span>
                    </label>
                  </>
                ) : (
                  <button type="button" className="sk-detail-install-btn" onClick={handleInstall} disabled={installing}>
                    <AddIcon size="sm" /><span>{installing ? "Installing…" : "Install skill"}</span>
                  </button>
                )}
                {meta.version && <span className="sk-detail-ver">v{meta.version}</span>}
              </div>
            </div>
          </div>

          {null}
          <div className="sk-detail-toolbar">
            <button type="button"
              className={`sk-detail-tab${mode === "preview" ? " sk-detail-tab--active" : ""}`}
              onClick={() => setMode("preview")}>
              <FileTextIcon size="sm" /><span>Preview</span>
            </button>
            <button type="button"
              className={`sk-detail-tab${mode === "code" ? " sk-detail-tab--active" : ""}`}
              onClick={() => setMode("code")}>
              <Code2Icon size="sm" /><span>Source</span>
            </button>
          </div>

          {null}
          {loading ? (
            <div className="sk-detail-loading" aria-busy="true">
              <Skeleton count={5} height={18} />
            </div>
          ) : mode === "code" ? (
            <pre className="sk-detail-code"><code>{rawMd}</code></pre>
          ) : (
            <div className="sk-detail-content">
              {null}
              {Object.keys(meta).length > 0 && (
                <div className="sk-detail-meta-grid">
                  {Object.entries(meta)
                    .filter(([k]) => !["slug", "name", "description", "description_zh", "description_en"].includes(k))
                    .map(([k, v]) => (
                      <div key={k} className="sk-detail-meta-item">
                        <span className="sk-detail-meta-label">{k}</span>
                        <span className="sk-detail-meta-value">{v}</span>
                      </div>
                    ))}
                </div>
              )}
              {body ? (
                <Markdown complete>{body}</Markdown>
              ) : (
                <p className="sk-detail-empty">No detailed description is available.</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
