/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ComponentType, ReactNode } from "react";
import { useSlotComponents } from "@ninide/ui-runtime/client";
import type { HomeModeId } from "@ninide/ui-shared";

export type HomeSceneTabsProps = {
   
  modes: readonly { id: HomeModeId; label: string }[];
   
  activeMode: HomeModeId;
   
  onSelect: (id: HomeModeId) => void;
};

export function HomeSceneTabs({
  fallback,
  ...props
}: HomeSceneTabsProps & { fallback: ReactNode }): ReactNode {
  const impls = useSlotComponents("home.scene-tabs");
  const Impl = impls[0] as ComponentType<HomeSceneTabsProps> | undefined;
  if (!Impl) return fallback;
  return <Impl {...props} />;
}

export type HomePracticeCasesProps = {

  onSelect: (prompt: string) => void;
};

export function HomePracticeCases({
  fallback,
  ...props
}: HomePracticeCasesProps & { fallback: ReactNode }): ReactNode {
  const impls = useSlotComponents("home.practice-cases");
  const Impl = impls[0] as ComponentType<HomePracticeCasesProps> | undefined;
  if (!Impl) return fallback;
  return <Impl {...props} />;
}
