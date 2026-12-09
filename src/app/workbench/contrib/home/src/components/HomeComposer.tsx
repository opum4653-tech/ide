/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Composer } from "@app/ui-conversation";
import type { LucideIcon } from "lucide-react";

interface HomeComposerProps {
  sceneTag?: { label: string; icon: LucideIcon } | null;
  onClearSceneTag?: () => void;
  onSend: (text: string) => void;
}

export function HomeComposer({ sceneTag, onClearSceneTag, onSend }: HomeComposerProps) {
  return (
    <Composer
      streaming={false}
      onSend={onSend}
      onCancel={() => {}}
      sceneTag={sceneTag}
      onClearSceneTag={onClearSceneTag}
    />
  );
}
