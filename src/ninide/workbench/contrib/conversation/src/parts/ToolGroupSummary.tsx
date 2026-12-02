/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ToolGroupCard, type ToolGroupSummaryProps } from "../components/UnifiedChatCard";

export type { ToolGroupSummaryProps };

export function ToolGroupSummary(props: ToolGroupSummaryProps) {
  return <ToolGroupCard {...props} />;
}
