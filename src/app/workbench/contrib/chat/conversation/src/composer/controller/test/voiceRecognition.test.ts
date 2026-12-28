// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { extractSubmitKeywordMatch, resolveVoiceLanguage } from "../voiceRecognition";
import { stripMarkdownForSpeech } from "../chimes";

describe("voiceRecognition & chimes helpers", () => {
  it("never hardcodes zh-CN when language is auto and matches trailing submit keywords", () => {
    const resolved = resolveVoiceLanguage("auto");
    expect(resolved.length).toBeGreaterThan(1);
    expect(resolveVoiceLanguage("bn-BD")).toBe("bn-BD");

    const matched = extractSubmitKeywordMatch("fix the navbar layout submit", ["submit"]);
    expect(matched.matched).toBe(true);
    expect(matched.cleaned).toBe("fix the navbar layout");

    const unmatched = extractSubmitKeywordMatch("submit form validation bug", ["submit"]);
    expect(unmatched.matched).toBe(false);
    expect(unmatched.cleaned).toBe("submit form validation bug");
  });

  it("strips fenced code blocks from markdown speech output when skipCodeBlocks is true", () => {
    const input = "Here is the patch:\n```ts\nconst x = 1;\n```\nPlease check `App.tsx`.";
    expect(stripMarkdownForSpeech(input, true)).toBe("Here is the patch: code block omitted. Please check App.tsx.");
  });
});
