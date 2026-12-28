/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolve } from "node:path";
import type { LspMarker } from "../../../platform/workspace/lsp/common/lspTypes";
import { ProxyChannel } from "../../../base/parts/ipc/common/ipc";
import { registerIpcChannel } from "./channelRouter";
import { collectTsDiagnostics, getAllMarkers } from "../../../platform/workspace/lsp/node/markerStore";

let lspChannelRegistered = false;

export function registerLspIpcChannel(resolveCwd: () => string): void {
	if (lspChannelRegistered) return;
	lspChannelRegistered = true;
	registerIpcChannel(
		"lsp",
		ProxyChannel.fromService({
			async getMarkers(arg?: { file?: string; limit?: number }): Promise<LspMarker[]> {
				const cwd = resolveCwd();
				const limit = arg?.limit ?? 80;
				try {
					if (arg?.file) {
						const ts = collectTsDiagnostics(cwd, arg.file, limit);
						// Merge in any cached editor markers for the same file.
						const cached = getAllMarkers(Math.max(limit, 100)).filter(
							(m) => resolve(m.file).toLowerCase() === resolve(cwd, arg.file!).toLowerCase(),
						);
						const seen = new Set<string>();
						const merged: LspMarker[] = [];
						for (const m of [...ts, ...cached]) {
							const key = `${m.file}:${m.line}:${m.column}:${m.code ?? ""}:${m.message}`;
							if (seen.has(key)) continue;
							seen.add(key);
							merged.push(m);
						}
						return merged.slice(0, limit);
					}
				} catch {
					// Fall back to cached markers
				}
				return getAllMarkers(arg?.limit ?? 100);
			},
			async checkProject(arg?: { cwd?: string; limit?: number }): Promise<LspMarker[]> {
				const cwd = arg?.cwd || resolveCwd();
				try {
					return collectTsDiagnostics(cwd, undefined, arg?.limit ?? 80);
				} catch {
					return [];
				}
			},
		}),
	);
}
