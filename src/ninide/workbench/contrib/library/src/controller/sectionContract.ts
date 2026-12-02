/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ComponentType } from "react";
import type { AgentEntry } from "@ninide/shared-types";

export type LibrarySectionIconId =
  | "files"
  | "artifacts"
  | "knowledge"
  | "cloud"
  | "inspiration"
  | "generic";

export interface LibrarySectionProps {
   
  active: boolean;
   
  cwd?: string;
   
  sessionId?: string;
   
  onToast?: (message: string) => void;
   
  onLaunch?: (prompt: string, agent?: AgentEntry) => void;
   
  onOpenKnowledge?: (id: string, url?: string) => void;
}

export interface LibrarySectionMeta {
   
  id: string;
   
  label: string;
   
  icon?: LibrarySectionIconId;
   
  order?: number;
   
  hint?: string;
}

export type LibrarySectionComponent = ComponentType<LibrarySectionProps> & {
  readonly librarySection: LibrarySectionMeta;
};

export function defineLibrarySection(
  meta: LibrarySectionMeta,
  Component: ComponentType<LibrarySectionProps>,
): LibrarySectionComponent {
  Object.defineProperty(Component, "librarySection", {
    value: meta,
    enumerable: true,
    configurable: true,
  });
  return Component as unknown as LibrarySectionComponent;
}

export function readLibrarySectionMeta(value: unknown): LibrarySectionMeta | null {
  if (typeof value !== "function") return null;
  const meta = (value as Partial<LibrarySectionComponent>).librarySection;
  if (!meta || typeof meta.id !== "string" || typeof meta.label !== "string") {
    return null;
  }

  if (meta.id.length === 0 || meta.label.length === 0) return null;
  return meta;
}

export interface LibraryPageProps {
   
  initialSection?: string;
  cwd?: string;
  sessionId?: string;
  onToast?: (message: string) => void;
  onLaunch?: (prompt: string, agent?: AgentEntry) => void;
  onOpenKnowledge?: (id: string, url?: string) => void;
}

export const LIBRARY_SECTION_IDS = {
  files: "my-files",
  knowledge: "knowledge",
  cloud: "cloud-storage",
  inspiration: "inspiration",
} as const;
