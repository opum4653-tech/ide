/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ExtensionAuditSection } from "../components/ExtensionAuditSection";
import { ExtensionPolicySection } from "../components/ExtensionPolicySection";

export const EXTENSION_POLICY_SECTIONS = [
  ExtensionPolicySection,
  ExtensionAuditSection,
] as const;
