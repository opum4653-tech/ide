/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { scrubSecretsFromText } from "../../../../node/tools/guard/security/secretScrubber";

describe("secretScrubber", () => {
  it("redacts built-in and custom user-supplied regex patterns safely", () => {
    const sample = "token sk-ant-abcdefghijklmnopqrstuvwx and custom NIN_SECRET_XYZ999";
    const result = scrubSecretsFromText(sample, ["NIN_SECRET_[A-Z0-9]+", "[invalid-regex("]);
    expect(result.redactedCount).toBe(2);
    expect(result.text).toContain("[REDACTED:ANTHROPIC_KEY]");
    expect(result.text).toContain("[REDACTED:CUSTOM_1]");
  });
});
