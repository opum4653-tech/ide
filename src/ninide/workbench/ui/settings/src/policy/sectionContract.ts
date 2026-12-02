/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ComponentType } from "react";

export interface PolicySectionProps {
   
  onToast?: (message: string) => void;
}

export interface PolicySectionMeta {
   
  id: string;
   
  order?: number;
}

export type PolicySectionComponent = ComponentType<PolicySectionProps> & {
  readonly policySection: PolicySectionMeta;
};

export function definePolicySection(
  meta: PolicySectionMeta,
  Component: ComponentType<PolicySectionProps>,
): PolicySectionComponent {
  Object.defineProperty(Component, "policySection", {
    value: meta,
    enumerable: true,
    configurable: true,
  });
  return Component as unknown as PolicySectionComponent;
}

export function readPolicySectionMeta(value: unknown): PolicySectionMeta | null {
  if (typeof value !== "function") return null;
  const meta = (value as Partial<PolicySectionComponent>).policySection;
  if (!meta || typeof meta.id !== "string" || meta.id.length === 0) return null;
  return meta;
}

export const POLICY_SECTION_IDS = {
  extensionPolicy: "extension-policy",
  extensionAudit: "extension-audit",
} as const;
