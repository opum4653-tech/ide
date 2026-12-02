/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useThemeSnapshot } from "@ninide/ui-theme/client";
import { ConversationMarkdown } from "../components/conversationSlots";
import type { MessagePartRenderProps } from "./registryDefaults";

export function TextMessagePart(props: MessagePartRenderProps) {

  const currentTheme = useThemeSnapshot((s) => s.current());
   
  if (props.part.kind !== "text") return null;
  const resolvedTheme = (props.theme ?? currentTheme) as "light" | "dark";
  return (
    <ConversationMarkdown
      text={props.part.text}
      streaming={props.isStreaming}
      complete={props.complete}
      markdownTheme="loose"
      theme={resolvedTheme}
      config={props.markdownConfig as never}
    />
  );
}
