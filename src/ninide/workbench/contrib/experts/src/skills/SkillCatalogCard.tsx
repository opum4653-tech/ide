/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SkillItem } from "@ninide/shared-types";
import { AddIcon, CheckIcon, SparklesIcon } from "@ninide/ui-primitives/icons";
import { ConnectorIcon } from "../shared/components/ConnectorIcon";
import { LetterAvatar } from "../shared/components/LetterAvatar";
import { englishIdentifier, englishText } from "../shared/controller/englishText";

export function SkillCatalogCard({
  skill, installed, onAdd, onOpen,
  root,
}: {
  skill: SkillItem;
  installed?: boolean;
  onAdd: (skill: SkillItem) => void;
  onOpen: (skill: SkillItem) => void;
  root?: string;
}) {

  const openFromCard = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(skill); }
  };
  const name = englishText(skill.name, englishIdentifier(skill.id, "Skill"));
  const description = englishText(skill.descEn || skill.desc, "Description is not available in English.");
  return (
    <div className={`sk-card${installed ? " sk-card--installed" : ""}`}
      role="button" tabIndex={0}
      onClick={() => onOpen(skill)}
      onKeyDown={openFromCard}
      style={{ cursor: "pointer" }}>
      <div className="sk-card-top">
        {skill.iconLocal ? (
          <ConnectorIcon local={skill.iconLocal} name={skill.name} size={32} shape="square" root={root} />
        ) : (
          <LetterAvatar name={skill.name} size={32} shape="square" />
        )}
        <button type="button"
          className={`sk-add${installed ? " sk-add--done" : ""}`}
          title={installed ? "Installed" : "Install or import"}
          onClick={(e) => { e.stopPropagation(); !installed && onAdd(skill); }}
          disabled={installed}>
          {installed ? <CheckIcon size="sm" /> : <AddIcon size="sm" />}
        </button>
      </div>
      <div className="sk-card-title">
        {skill.featured && <SparklesIcon size={12} className="sk-card-star" />}
        <span className="sk-card-name-text">{name}</span>
      </div>
      <p className="sk-card-desc">{description}</p>
    </div>
  );
}
