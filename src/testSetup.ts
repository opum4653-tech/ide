/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import "@testing-library/jest-dom/vitest";

const { preloadMarkdownRuntime } = await import("@ninide/ui-markdown/components");
await preloadMarkdownRuntime();

