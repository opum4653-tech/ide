/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ThoughtCard } from "../components/UnifiedChatCard";
import type { MessagePartRenderProps } from "./registryDefaults";

export function ThoughtMessagePart(props: MessagePartRenderProps) {
  return <ThoughtCard {...props} />;
}
