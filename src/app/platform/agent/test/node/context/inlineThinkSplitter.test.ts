/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { InlineThinkStreamSplitter, stripInlineThinkBlocks } from "../../../node/context/inlineThinkSplitter";

describe("InlineThinkStreamSplitter", () => {
  it("routes <think>...</think> across split chunks into thinking_delta and keeps reply clean", () => {
    const splitter = new InlineThinkStreamSplitter();
    const collected = [
      ...splitter.push("<thi"),
      ...splitter.push("nk>Inspecting "),
      ...splitter.push("codebase</thi"),
      ...splitter.push("nk>Here is the answer."),
      ...splitter.flush(),
    ];

    const coalesced = collected.reduce<typeof collected>((acc, item) => {
      const prev = acc[acc.length - 1];
      if (prev && prev.kind === item.kind) {
        prev.text += item.text;
      } else {
        acc.push({ ...item });
      }
      return acc;
    }, []);

    expect(coalesced).toEqual([
      { kind: "thinking_delta", text: "Inspecting codebase" },
      { kind: "text_delta", text: "Here is the answer." },
    ]);
  });

  it("strips closed or unclosed <think> blocks from final message text", () => {
    expect(stripInlineThinkBlocks("<think>secret chain</think>\nFinal answer")).toBe("\nFinal answer".trimStart());
    expect(stripInlineThinkBlocks("<think>still open")).toBe("");
    expect(stripInlineThinkBlocks("Plain output")).toBe("Plain output");
  });
});
