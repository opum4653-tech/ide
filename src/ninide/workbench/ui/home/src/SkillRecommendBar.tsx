/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useState } from "react";
import { Marquee, Skeleton } from "@ninide/ui-primitives";
import { PauseIcon, SparklesIcon } from "@ninide/ui-primitives/icons";
import { useT } from "@/lib/platform/i18n";

export interface SkillRecommend {
  id: string;
  icon: string;
  label: string;
  prompt: string;
}

export interface SkillRecommendBarProps {
  skills: ReadonlyArray<SkillRecommend>;
  onSelectSkill(skill: SkillRecommend): void;
  loading?: boolean;
}

export const SkillRecommendBar = memo(function SkillRecommendBar({
  skills, onSelectSkill, loading,
}: SkillRecommendBarProps) {
  const [paused, setPaused] = useState(false);
  const titleText = useT("skill.bar.title");

  if (loading) {
    return (
      <div className="skill-recommend-bar skill-recommend-bar--loading">
        <Skeleton width={80} height={12} />
        <div style={{ display: "flex", gap: 12 }}>
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} width={140} height={48} borderRadius={10} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="skill-recommend-bar">
      <div className="skill-recommend-bar__title">{titleText}</div>
      <Marquee speed={30} pauseOnHover>
        {skills.map((skill) => (
          <button
            key={skill.id}
            type="button"
            className="skill-recommend-chip"
            onClick={() => onSelectSkill(skill)}
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
          >
            <span className="skill-recommend-chip__icon" aria-hidden><SparklesIcon size="sm" /></span>
            <span className="skill-recommend-chip__label">{skill.label}</span>
          </button>
        ))}
      </Marquee>
      {paused && <span className="skill-recommend-bar__hint"><PauseIcon size="sm" /></span>}
    </div>
  );
});
