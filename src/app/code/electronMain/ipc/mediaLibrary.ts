/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain } from "electron";
import { mediaLibrary } from "../../../platform/agent/node/sessions/mediaLibrary";
import { recordValue, requiredString } from "./validation";

export function registerMediaLibraryIpc(): void {
	ipcMain.handle("library:list", async () => ({ items: await mediaLibrary().list() }));

	ipcMain.handle("library:read", async (_e, args: unknown) => {
		const payload = recordValue(args ?? {}, "library:read payload");
		const id = requiredString(payload.id, "id");
		const { item, data } = await mediaLibrary().read(id);
		return { item, data: Buffer.from(data).toString("base64") };
	});

	ipcMain.handle("library:remove", async (_e, args: unknown) => {
		const payload = recordValue(args ?? {}, "library:remove payload");
		const id = requiredString(payload.id, "id");
		return { ok: await mediaLibrary().remove(id) };
	});
}
