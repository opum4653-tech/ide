/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExpertItem } from "@ninide/shared-types";
import { OpenExternalIcon } from "@ninide/ui-primitives/icons";
import { openUrl } from "@ninide/ui-contract/pi-client";
import { ThumbImg } from "../shared/components/ThumbImg";
import { englishIdentifier, englishText, isEnglishText } from "../shared/controller/englishText";

function piDevUrlFor(slug: string | undefined): string | null {
  if (!slug) return null;
  const trimmed = slug.trim().replace(/^\/+|\/+$/g, "");
  if (!trimmed) return null;

  if (!/^@?[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(trimmed)) return null;
  return "https://pi.dev/packages/" + trimmed;
}

function subtitle(e: ExpertItem, title: string): string {
  const cands = e.type === "team" ? [e.author, e.name] : [e.name];
  const candidate = cands.find((value) => isEnglishText(value))?.trim() ?? "";
  return candidate && englishIdentifier(candidate, "") !== title ? candidate : "";
}

export function ExpertCard({
  expert, root, onSummon,
}: {
  expert: ExpertItem;
  root?: string;
  onSummon: (expert: ExpertItem) => void;
}) {
  const title = englishText(expert.title, englishIdentifier(expert.name, "Expert"));
  const sub = subtitle(expert, title);
  const description = englishText(expert.desc, "Description is not available in English.");
  const tags = expert.tags.filter((tag) => isEnglishText(tag));
  const ribbon = isEnglishText(expert.ribbon) ? expert.ribbon : "";

  const summonFromCard = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSummon(expert); }
  };
  return (
    <div className="ec-card" role="button" tabIndex={0}
      onClick={() => onSummon(expert)}
      onKeyDown={summonFromCard}
      title={`Start a conversation with ${title}`}>
      <button type="button" className="ec-card-summon"
        onClick={(ev) => { ev.stopPropagation(); onSummon(expert); }}>
        Open
      </button>
      <div className="ec-card-head">
        <ThumbImg name={expert.name} local={expert.avatarLocal} url={expert.avatarUrl} root={root}
          size={44} shape="circle" />
        <div className="ec-card-titles">
          <div className="ec-card-title-row">
            <span className="ec-card-title">{title}</span>
            {ribbon && (
              <span className="ec-card-ribbon" title={ribbon}>
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
                  <path d="M6 1l1.3.9 1.6-.2.6 1.5 1.4.8-.3 1.6.8 1.4-1 1.3.1 1.6-1.5.5-.9 1.3-1.6-.3L6 11l-1.5-.8-1.6.3-.9-1.3-1.5-.5.1-1.6-1-1.3.8-1.4-.3-1.6 1.4-.8.6-1.5 1.6.2z"
                    fill="var(--ec-ribbon-bg, #3d3d3d)" />
                  <path d="M5.4 7.6 4 6.2l.8-.8.6.6 1.8-1.8.8.8z" fill="#f7d18f" />
                </svg>
                <span>{ribbon}</span>
              </span>
            )}
          </div>
          {sub && <div className="ec-card-sub">{sub}</div>}
        </div>
      </div>
      <p className="ec-card-desc">{description}</p>
      {tags.length > 0 && (
        <div className="ec-card-tags">
          {tags.slice(0, 3).map((t, i) => (
            <span key={i} className="ec-card-tag">{t}</span>
          ))}
        </div>
      )}
      {(() => {
        const url = piDevUrlFor(expert.piDevSlug);
        if (!url) return null;
        return (
          <button
            type="button"
            className="ec-card-pidev"
            onClick={(ev) => { ev.stopPropagation(); openUrl(url).catch(() => {   }); }}
            title={`View ${expert.piDevSlug} on pi.dev`}
            aria-label={`View ${title} on pi.dev`}
          >
            <OpenExternalIcon size="sm" />
            <span>View on pi.dev</span>
          </button>
        );
      })()}
    </div>
  );
}
