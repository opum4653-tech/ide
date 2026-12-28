/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *
 *  Inline <think> stream splitter adapted from OpenHands (MIT License).
 *--------------------------------------------------------------------------------------------*/

export interface InlineThinkSegment {
  kind: "thinking_delta" | "text_delta";
  text: string;
}

const OPEN_TAG = "<think>";
const CLOSE_TAG = "</think>";

/**
 * Stateful incremental splitter that peels `<think>...</think>` reasoning segments
 * from streamed model `text_delta` chunks, handling tag boundaries split across chunks.
 */
export class InlineThinkStreamSplitter {
  private inThink = false;
  private carry = "";

  reset(): void {
    this.inThink = false;
    this.carry = "";
  }

  push(chunk: string): InlineThinkSegment[] {
    if (!chunk) return [];
    let input = this.carry + chunk;
    this.carry = "";
    const out: InlineThinkSegment[] = [];

    while (input.length > 0) {
      const targetTag = this.inThink ? CLOSE_TAG : OPEN_TAG;
      const lower = input.toLowerCase();
      const idx = lower.indexOf(targetTag);

      if (idx !== -1) {
        const before = input.slice(0, idx);
        if (before) {
          this.appendSegment(out, this.inThink ? "thinking_delta" : "text_delta", before);
        }
        this.inThink = !this.inThink;
        input = input.slice(idx + targetTag.length);
        continue;
      }

      // Hold a trailing prefix if it could be the beginning of `<think>` or `</think>`.
      const partialLen = trailingPartialTagLength(lower, targetTag);
      if (partialLen > 0) {
        const body = input.slice(0, input.length - partialLen);
        if (body) {
          this.appendSegment(out, this.inThink ? "thinking_delta" : "text_delta", body);
        }
        this.carry = input.slice(input.length - partialLen);
        break;
      }

      this.appendSegment(out, this.inThink ? "thinking_delta" : "text_delta", input);
      break;
    }

    return out;
  }

  flush(): InlineThinkSegment[] {
    if (!this.carry) return [];
    const leftover = this.carry;
    this.carry = "";
    return [{ kind: this.inThink ? "thinking_delta" : "text_delta", text: leftover }];
  }

  private appendSegment(
    out: InlineThinkSegment[],
    kind: "thinking_delta" | "text_delta",
    text: string,
  ): void {
    const prev = out[out.length - 1];
    if (prev && prev.kind === kind) {
      prev.text += text;
    } else {
      out.push({ kind, text });
    }
  }
}

function trailingPartialTagLength(lowerText: string, tag: string): number {
  const maxCheck = Math.min(tag.length - 1, lowerText.length);
  for (let len = maxCheck; len >= 1; len--) {
    if (lowerText.endsWith(tag.slice(0, len))) {
      return len;
    }
  }
  return 0;
}

/**
 * Strips leading/inline `<think>...</think>` blocks from settled assistant message text.
 */
export function stripInlineThinkBlocks(text: string): string {
  if (!text || !text.includes("<think")) return text;
  const withoutClosed = text.replace(/<think>[\s\S]*?<\/think>/gi, "");
  return withoutClosed.replace(/<think>[\s\S]*$/i, "").trimStart();
}
