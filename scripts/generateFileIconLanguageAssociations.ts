/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = process.cwd();
const languageRoot = resolve(
  root,
  "node_modules/monaco-editor/esm/vs/basic-languages",
);
const outputPath = resolve(
  root,
  "src/ninide/workbench/browser/lib/files/fileIconLanguageAssociations.json",
);
const monacoPackage = JSON.parse(
  await readFile(
    resolve(root, "node_modules/monaco-editor/package.json"),
    "utf8",
  ),
);
const extensions = new Map();
const fileNames = new Map();

function readStringArray(source, key) {
  const match = new RegExp(`\\b${key}\\s*:\\s*\\[([^\\]]*)\\]`).exec(source);
  if (!match) return [];
  return [...match[1].matchAll(/(["'])(.*?)\1/g)].map((entry) => entry[2]);
}

function addAssociation(map, key, languageId) {
  const normalizedKey = key.toLowerCase();
  const ids = map.get(normalizedKey) ?? [];
  if (!ids.includes(languageId)) ids.push(languageId);
  map.set(normalizedKey, ids);
}

const languageDirectories = (await readdir(languageRoot, {
  withFileTypes: true,
})).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();

for (const directory of languageDirectories) {
  const contributionPath = resolve(
    languageRoot,
    directory,
    `${directory}.contribution.js`,
  );
  let source;
  try {
    source = await readFile(contributionPath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") continue;
    throw error;
  }

  const id = /\bid:\s*(["'])(.*?)\1/.exec(source)?.[2];
  if (!id) throw new Error(`Missing language id in ${contributionPath}`);

  for (const extension of readStringArray(source, "extensions")) {
    addAssociation(extensions, extension.replace(/^\./, ""), id);
  }
  for (const fileName of readStringArray(source, "filenames")) {
    addAssociation(fileNames, fileName, id);
  }
}

const toSortedObject = (map) =>
  Object.fromEntries(
    [...map.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, ids]) => [key, ids.sort()]),
  );

await writeFile(
  outputPath,
  `${JSON.stringify(
    {
      source: `monaco-editor ${monacoPackage.version} built-in language contributions`,
      extensions: toSortedObject(extensions),
      fileNames: toSortedObject(fileNames),
    },
    null,
    2,
  )}\n`,
);

console.log(
  `Wrote ${extensions.size} extensions and ${fileNames.size} filenames to ${outputPath}`,
);
