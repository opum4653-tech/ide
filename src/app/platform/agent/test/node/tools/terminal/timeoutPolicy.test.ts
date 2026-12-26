/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { checkForegroundTimeoutPolicy, getMaxForegroundTimeoutSeconds } from "../../../../common/tools/terminal/policy/timeoutPolicy";

describe("terminal foreground timeout policy", () => {
  it("caps foreground command timeout at 90% of idle threshold and allows input or short commands", () => {
    expect(getMaxForegroundTimeoutSeconds(100)).toBe(90);
    expect(
      checkForegroundTimeoutPolicy({
        command: "node long-script.mjs",
        timeoutSeconds: 95,
        idleTimeoutSeconds: 100,
      }),
    ).toContain("Refusing foreground command with timeout=95s");

    expect(
      checkForegroundTimeoutPolicy({
        command: "node quick.mjs",
        timeoutSeconds: 30,
        idleTimeoutSeconds: 100,
      }),
    ).toBeNull();

    expect(
      checkForegroundTimeoutPolicy({
        command: "more-input",
        isInput: true,
        timeoutSeconds: 95,
        idleTimeoutSeconds: 100,
      }),
    ).toBeNull();
  });
});
