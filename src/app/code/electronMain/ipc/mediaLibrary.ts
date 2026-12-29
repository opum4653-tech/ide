/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { wrapIpcHandler } from "./wrap";
import { mediaLibrary } from "../../../platform/agent/node/sessions/mediaLibrary";
import { recordValue, requiredString } from "./validation";

export function registerMediaLibraryIpc(): void {
	wrapIpcHandler("library:list", async () => ({ items: await mediaLibrary().list() }));

	wrapIpcHandler("library:read", async (_e, args: unknown) => {
		const payload = recordValue(args ?? {}, "library:read payload");
		const id = requiredString(payload.id, "id");
		const { item, data } = await mediaLibrary().read(id);
		return { item, data: Buffer.from(data).toString("base64") };
	});

	wrapIpcHandler("library:remove", async (_e, args: unknown) => {
		const payload = recordValue(args ?? {}, "library:remove payload");
		const id = requiredString(payload.id, "id");
		return { ok: await mediaLibrary().remove(id) };
	});
}
