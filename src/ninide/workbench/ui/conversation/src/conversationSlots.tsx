/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ComponentType, ReactNode, RefObject } from "react";
import { useSlotComponents } from "@ninide/ui-runtime/client";
import { Markdown, type MarkdownConfig, type MarkdownTheme } from "@ninide/ui-markdown";
import type { TimelineNode } from "@/lib/ui/timelineUtils";
import { StreamingMarkdown } from "./StreamingMarkdown";
import type { ComposerProps } from "./Composer";

export type ConversationMarkdownProps = {
   
  text: string;
   
  streaming: boolean;
   
  complete: boolean;
  markdownTheme: MarkdownTheme;
   
  theme?: "light" | "dark";
  config?: MarkdownConfig;
};

export function ConversationMarkdown(props: ConversationMarkdownProps): ReactNode {
  const impls = useSlotComponents("conversation.message.markdown");
  const Impl = impls[0] as ComponentType<ConversationMarkdownProps> | undefined;
  if (Impl) return <Impl {...props} />;
   
  if (props.streaming) {
    return <StreamingMarkdown text={props.text} markdownTheme={props.markdownTheme} />;
  }
  return (
    <Markdown
      complete={props.complete}
      markdownTheme={props.markdownTheme}
      theme={props.theme}
      config={props.config}
    >
      {props.text}
    </Markdown>
  );
}

export type ConversationBodyProps = {
   
  timeline: readonly TimelineNode[];
   
  renderNode: (args: { node: TimelineNode; index: number }) => ReactNode;
  sessionId?: string;
  streaming: boolean;

  virtualized: boolean;

  scrollRef?: RefObject<HTMLElement | null>;
};

export function ConversationBody({
  fallback,
  ...props
}: ConversationBodyProps & { fallback: ReactNode }): ReactNode {
  const impls = useSlotComponents("conversation.body");
  const Impl = impls[0] as ComponentType<ConversationBodyProps> | undefined;
  if (!Impl) return fallback;
  return <Impl {...props} />;
}

export function ConversationComposer({
  fallback,
  ...props
}: ComposerProps & { fallback: ReactNode }): ReactNode {
  const impls = useSlotComponents("conversation.composer");
  const Impl = impls[0] as ComponentType<ComposerProps> | undefined;
  if (!Impl) return fallback;
  return <Impl {...props} />;
}

export type ConversationToolSideProps = {
   
  view: string;
  sessionId?: string;
  cwd?: string;
   
  open: boolean;
};

export function ConversationToolSide(props: ConversationToolSideProps): ReactNode {
  const impls = useSlotComponents("conversation.toolside");
  if (impls.length === 0) return null;
  return (
    <>
      {impls.map((impl, index) => {
        const Impl = impl as ComponentType<ConversationToolSideProps>;
        return <Impl key={index} {...props} />;
      })}
    </>
  );
}
