/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import setiTheme from "../../assets/fileIcons/seti/vs-seti-icon-theme.json";
import languageAssociations from "./file-icon-language-associations.json";

type ThemeVariantInput = {
  file: string;
  fileNames: object;
  fileExtensions: object;
  languageIds: object;
};

type ThemeVariant = {
  file: string;
  fileNames: Map<string, string>;
  fileExtensions: Map<string, string>;
  orderedExtensions: [string, string][];
  languageIds: Map<string, string>;
};

type IconDefinition = {
  fontCharacter: string;
  fontColor?: string;
};

type SetiIcon = {
  id: string;
  glyph: string;
  color: string;
};

const iconDefinitions = new Map<string, IconDefinition>(
  Object.entries(setiTheme.iconDefinitions),
);
const darkTheme = makeThemeVariant(setiTheme);
const lightTheme = makeThemeVariant(setiTheme.light);
const extensionLanguages = makeAssociationEntries(languageAssociations.extensions);
const fileNameLanguages = makeAssociationEntries(languageAssociations.fileNames);

function makeAssociationEntries(source: Record<string, string[]>) {
  return Object.entries(source).sort(
    (left, right) => right[0].length - left[0].length,
  );
}

function makeThemeVariant(input: ThemeVariantInput): ThemeVariant {
  const toMap = (source: object) =>
    new Map(
      Object.entries(source)
        .filter((entry): entry is [string, string] => typeof entry[1] === "string")
        .map(([key, value]) => [key.toLowerCase(), value]),
    );

  const fileExtensions = toMap(input.fileExtensions);

  return {
    file: input.file,
    fileNames: toMap(input.fileNames),
    fileExtensions,
    orderedExtensions: [...fileExtensions].sort(
      (left, right) => right[0].length - left[0].length,
    ),
    languageIds: toMap(input.languageIds),
  };
}

function getBaseName(fileName: string): string {
  const normalized = fileName.replace(/\\/g, "/");
  return normalized.slice(normalized.lastIndexOf("/") + 1).toLowerCase();
}

function getMappedIcon(
  fileName: string,
  theme: ThemeVariant,
): string | undefined {
  const dotlessName = fileName.startsWith(".") ? fileName.slice(1) : fileName;
  const byName =
    theme.fileNames.get(fileName) ?? theme.fileNames.get(dotlessName);
  if (byName) return byName;

  for (const [extension, iconId] of theme.orderedExtensions) {
    if (fileName === extension || fileName.endsWith(`.${extension}`)) {
      return iconId;
    }
  }

  const languageByName = fileNameLanguages.find(([name]) => name === fileName);
  for (const languageId of languageByName?.[1] ?? []) {
    const iconId = theme.languageIds.get(languageId);
    if (iconId) return iconId;
  }

  for (const [extension, languageIds] of extensionLanguages) {
    if (fileName === extension || fileName.endsWith(`.${extension}`)) {
      const iconId = languageIds
        .map((languageId) => theme.languageIds.get(languageId))
        .find((mappedIconId) => mappedIconId !== undefined);
      if (iconId) return iconId;
    }
  }

  return undefined;
}

function toSetiIcon(iconId: string): SetiIcon {
  const definition = iconDefinitions.get(iconId);
  if (!definition) {
    throw new Error(`Seti file icon theme references unknown icon "${iconId}"`);
  }

  const character = /^\\([0-9a-f]{4,6})$/i.exec(definition.fontCharacter);
  if (!character) {
    throw new Error(`Seti file icon "${iconId}" has an invalid font character`);
  }

  return {
    id: iconId,
    glyph: String.fromCodePoint(Number.parseInt(character[1], 16)),
    color: definition.fontColor ?? "currentColor",
  };
}

export function resolveFileIcon(
  fileName: string,
): { dark: SetiIcon; light: SetiIcon } {
  const baseName = getBaseName(fileName);
  const darkIconId = getMappedIcon(baseName, darkTheme) ?? darkTheme.file;
  const lightIconId =
    getMappedIcon(baseName, lightTheme) ??
    (darkIconId === darkTheme.file ? lightTheme.file : darkIconId);
  return {
    dark: toSetiIcon(darkIconId),
    light: toSetiIcon(lightIconId),
  };
}

export function FileIcon({
  fileName,
  kind = "file",
  expanded = false,
  className,
}: {
  fileName: string;
  kind?: "file" | "directory";
  expanded?: boolean;
  className?: string;
}) {
  if (kind === "directory") {
    return (
      <span
        className={[
          "ninide-file-icon",
          "codicon",
          expanded ? "codicon-folder-opened" : "codicon-folder",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
        aria-hidden="true"
      />
    );
  }

  const icon = resolveFileIcon(fileName);
  const darkStyle = { color: icon.dark.color };
  const lightStyle = { color: icon.light.color };

  return (
    <span
      className={["ninide-file-icon", "ninide-file-icon--seti", className]
        .filter(Boolean)
        .join(" ")}
      aria-hidden="true"
    >
      <span className="ninide-file-icon__dark" style={darkStyle}>
        {icon.dark.glyph}
      </span>
      <span className="ninide-file-icon__light" style={lightStyle}>
        {icon.light.glyph}
      </span>
    </span>
  );
}
