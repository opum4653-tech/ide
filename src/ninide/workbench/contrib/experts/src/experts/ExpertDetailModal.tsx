/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef } from "react";
import type { ExpertItem } from "@ninide/shared-types";
import { ThumbImg } from "../shared/components/ThumbImg";
import { englishIdentifier, englishText, isEnglishText } from "../shared/controller/englishText";

interface Props {
  expert: ExpertItem;
  root?: string;
  onClose: () => void;
   
  onSummon: (expert: ExpertItem, promptOverride?: string) => void;
}

export function ExpertDetailModal({ expert, root, onClose, onSummon }: Props) {
  const overlayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  const title = englishText(expert.title, englishIdentifier(expert.name, "Expert"));
  const sub = isEnglishText(expert.name) && englishIdentifier(expert.name, "") !== title ? expert.name : "";
  const description = isEnglishText(expert.desc) ? expert.desc : "";
  const tags = expert.tags.filter((tag) => isEnglishText(tag));
  const quickPrompts = (expert.quickPrompts ?? []).filter(isEnglishText).slice(0, 5);

  return (
    <div
      className="ec-modal-overlay"
      ref={overlayRef}
      role="presentation"
      onClick={(e) => { if (e.target === overlayRef.current) onClose(); }}
    >
      <div className="ec-modal">
        <button className="ec-modal-close" onClick={onClose} aria-label="Close">×</button>

        {null}
        <div className="ec-modal-header">
          <ThumbImg
            name={expert.name}
            local={expert.avatarLocal}
            url={expert.avatarUrl}
            root={root}
            size={64}
            shape="square"
          />
          <div className="ec-modal-info">
            <div className="ec-modal-title">{title}</div>
            <div className="ec-modal-meta">
              {sub && <span>{sub}</span>}
              {sub && isEnglishText(expert.cat) && <span className="ec-modal-dot">·</span>}
              {isEnglishText(expert.cat) && <span>{expert.cat}</span>}
            </div>
          </div>
        </div>

        {null}
        {description && (
          <div className="ec-modal-section">
            <div className="ec-modal-section-title">About</div>
            <p className="ec-modal-desc">{description}</p>
          </div>
        )}

        {null}
        {tags.length > 0 && (
          <div className="ec-modal-section">
            <div className="ec-modal-section-title">Specialties</div>
            <div className="ec-modal-tags">
              {tags.map((t, i) => (
                <span key={i} className="ec-modal-tag">{t}</span>
              ))}
            </div>
          </div>
        )}

        {null}
        {quickPrompts.length > 0 && (
          <div className="ec-modal-section">
            <div className="ec-modal-section-title">Try asking</div>
            <div className="ec-modal-quick-prompts">
              {quickPrompts.map((qp, i) => (
                <button
                  key={i}
                  className="ec-modal-qp-btn"
                  onClick={() => onSummon(expert, qp)}
                >
                  <span className="ec-modal-qp-text">"{qp}"</span>
                  <span className="ec-modal-qp-arrow">›</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {null}
        <button
          className="ec-modal-summon-btn"
          onClick={() => onSummon(expert)}
        >
          Start a conversation with {title}
        </button>
      </div>
    </div>
  );
}
