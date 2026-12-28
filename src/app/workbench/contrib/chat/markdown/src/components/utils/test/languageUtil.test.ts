/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import {
  formatLanguageDisplayName,
  isShellLanguage,
  resolveLanguageIconSpec,
} from "../languageUtil";
import { parseMarkdownCardsPayload } from "../../MarkdownCards";

describe("languageUtil formatting & official icons", () => {
  it("formats canonical language titles including Plain text, Bash, PowerShell, TypeScript, and JSON", () => {
    expect(formatLanguageDisplayName("")).toBe("Plain text");
    expect(formatLanguageDisplayName("plaintext")).toBe("Plain text");
    expect(formatLanguageDisplayName("text")).toBe("Plain text");
    expect(formatLanguageDisplayName("bash")).toBe("Bash");
    expect(formatLanguageDisplayName("sh")).toBe("Bash");
    expect(formatLanguageDisplayName("powershell")).toBe("PowerShell");
    expect(formatLanguageDisplayName("pwsh")).toBe("PowerShell");
    expect(formatLanguageDisplayName("ts")).toBe("TypeScript");
    expect(formatLanguageDisplayName("tsx")).toBe("TSX");
    expect(formatLanguageDisplayName("json")).toBe("JSON");
    expect(formatLanguageDisplayName("nix")).toBe("Nix");
    expect(formatLanguageDisplayName("elm")).toBe("Elm");
  });

  it("maps official codicon classes and shell detection", () => {
    expect(resolveLanguageIconSpec("bash")).toEqual({
      codiconClass: "codicon-terminal-bash",
      isShell: true,
    });
    expect(resolveLanguageIconSpec("powershell")).toEqual({
      codiconClass: "codicon-terminal-powershell",
      isShell: true,
    });
    expect(resolveLanguageIconSpec("plaintext")).toEqual({
      codiconClass: "codicon-file-text",
      isShell: false,
    });
    expect(isShellLanguage("bash")).toBe(true);
    expect(isShellLanguage("typescript")).toBe(false);
  });
});

describe("parseMarkdownCardsPayload", () => {
  it("parses grouped card payloads with https images and official icon names", () => {
    const raw = JSON.stringify({
      title: "Sportswear Catalog",
      groups: [
        {
          title: "Group 01",
          columns: 2,
          items: [
            {
              title: "Team Jerseys",
              description: "Custom jerseys",
              image: "https://example.com/jersey.png",
            },
            {
              title: "Quality",
              description: "Verified fabrics",
              icon: "shield-check",
            },
          ],
        },
      ],
    });
    const parsed = parseMarkdownCardsPayload(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.groups[0]?.items[0]?.image).toBe("https://example.com/jersey.png");
    expect(parsed?.groups[0]?.items[1]?.icon).toBe("shield-check");
  });

  it("rejects unsafe javascript: or data: image URLs while preserving the card item", () => {
    const raw = JSON.stringify({
      groups: [
        {
          title: "Unsafe test",
          items: [
            {
              title: "Blocked URL",
              image: "javascript:alert(1)",
              href: "data:text/html,hi",
            },
          ],
        },
      ],
    });
    const parsed = parseMarkdownCardsPayload(raw);
    expect(parsed?.groups[0]?.items[0]?.image).toBeUndefined();
    expect(parsed?.groups[0]?.items[0]?.href).toBeUndefined();
  });
});
