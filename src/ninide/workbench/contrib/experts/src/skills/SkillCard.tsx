/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SkillCatalogItem } from "@ninide/shared-types";
import { AddIcon, CheckIcon } from "@ninide/ui-primitives/icons";
import { LetterAvatar } from "../shared/components/LetterAvatar";
import { englishIdentifier, englishText } from "../shared/controller/englishText";

export function SkillCard({
  item, installed, onAdd,
}: {
  item: SkillCatalogItem;
  installed?: boolean;
  onAdd: (item: SkillCatalogItem) => void;
}) {
  const name = englishText(item.name, englishIdentifier(item.id, "Skill"));
  return (
    <article className={`sk-card${installed ? " sk-card--installed" : ""}`}>
      <div className="sk-card-head">
        <LetterAvatar name={item.name} color={item.color} size={32} shape="square" />
        <div className="sk-card-name">{name}</div>
        <button type="button"
          className={`sk-add${installed ? " sk-add--done" : ""}`}
          title={installed ? "Installed" : "Install or import"}
          onClick={() => !installed && onAdd(item)}
          disabled={installed}>
          {installed ? <CheckIcon size="sm" /> : <AddIcon size="sm" />}
        </button>
      </div>
      {item.reason && <div className="sk-card-reason">{englishText(item.reason, "")}</div>}
      <p className="sk-card-desc">{englishText(item.desc, "Description is not available in English.")}</p>
    </article>
  );
}
