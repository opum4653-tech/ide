/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { X, type LucideIcon } from "lucide-react";

export function ComposerSceneTag({
  sceneTag,
  onClear,
}: {
  sceneTag: { label: string; icon: LucideIcon } | null | undefined;
  onClear?: () => void;
}) {
  if (!sceneTag) return null;
  const Icon = sceneTag.icon;
  return (
    <div
      className="wb-composer__scene-tag"
      role="group"
      aria-label={`Task type: ${sceneTag.label}`}
    >
      <span className="wb-composer__scene-tag-icon" aria-hidden="true">
        <Icon size={14} />
      </span>
      <span className="wb-composer__scene-tag-text">{sceneTag.label}</span>
      <button
        type="button"
        className="wb-composer__scene-tag-remove"
        aria-label={`Remove ${sceneTag.label}`}
        onClick={(e) => {
          e.stopPropagation();
          onClear?.();
        }}
      >
        <X size={12} strokeWidth={2} />
      </button>
    </div>
  );
}
