/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LinkifyIt } from "linkify-it";
import { SKIP, visitParents } from "unist-util-visit-parents";
import type { Root, Parents, PhrasingContent } from "mdast";

type LinkifyInstance = LinkifyIt;

type Options = {
  linkify?: LinkifyInstance;
};

function createNodesFromMatches(
  value: string,
  matches: NonNullable<ReturnType<LinkifyInstance["match"]>>,
  asInlineCode = false,
): PhrasingContent[] {
  const nodes: PhrasingContent[] = [];
  let lastIndex = 0;

  for (const match of matches) {
    const start = match.index ?? 0;
    const end = match.lastIndex ?? start;
    if (start > lastIndex) {
      const sliceValue = value.slice(lastIndex, start);
      nodes.push(
        asInlineCode
          ? { type: "inlineCode", value: sliceValue }
          : { type: "text", value: sliceValue },
      );
    }
    const textValue = match.raw || match.text || value.slice(start, end);
    nodes.push({
      type: "link",
      url: match.url,
      children: [
        asInlineCode
          ? { type: "inlineCode", value: textValue }
          : { type: "text", value: textValue },
      ],
    });
    lastIndex = end;
  }

  if (lastIndex < value.length) {
    const sliceValue = value.slice(lastIndex);
    nodes.push(
      asInlineCode
        ? { type: "inlineCode", value: sliceValue }
        : { type: "text", value: sliceValue },
    );
  }

  return nodes;
}

export function remarkLinkifyIt(options: Options = {}) {
  const linkify =
    options.linkify ??
    new LinkifyIt({
      fuzzyLink: false,
      fuzzyIP: false,
    });

  const hasLinkAncestor = (ancestors: Parents[]) =>
    ancestors.some((a) => a.type === "link" || a.type === "linkReference");

  const processNode = (
    node: { type: string; value?: string },
    index: number,
    parent: Parents,
  ): number | undefined => {
    const matches = linkify.match(node.value ?? "");
    if (!matches || matches.length === 0) return undefined;
    const replacement = createNodesFromMatches(
      node.value ?? "",
      matches,
      node.type === "inlineCode",
    );
    if (replacement.length === 0) return undefined;
    parent.children.splice(index, 1, ...replacement);
    return index + replacement.length;
  };

  const visitChildren = (tree: Root) => {
    visitParents(tree, ["text", "inlineCode"], (node, ancestors) => {
      if (hasLinkAncestor(ancestors as Parents[])) return SKIP;
      const parent = ancestors[ancestors.length - 1] as Parents | undefined;
      if (!parent || !("children" in parent)) return undefined;
      const children = parent.children as unknown[];
      const index = children.indexOf(node);
      if (index === -1) return undefined;
      const nextIndex = processNode(node as { type: string; value?: string }, index, parent);
      if (nextIndex !== undefined) {
        return [SKIP, nextIndex];
      }
      return undefined;
    });
  };

  return (tree: Root) => {
    visitChildren(tree);
  };
}
