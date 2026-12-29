/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { agentHome, vaultDir } from "@app/storage";
import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export function defaultHarnessTokenPath(): string {
	return join(vaultDir(), "app-harness-token");
}

function validToken(value: unknown): value is string {
	return typeof value === "string" && /^[A-Za-z0-9_-]{20,256}$/.test(value);
}

export async function resolveHarnessAuthToken(options: { envToken?: string; path?: string } = {}): Promise<string> {
	if (validToken(options.envToken)) return options.envToken;
	const path = options.path ?? defaultHarnessTokenPath();
	for (const candidate of [path, join(agentHome(), "app-harness-token")]) {
		try {
			const persisted = (await readFile(candidate, "utf8")).trim();
			if (validToken(persisted)) {
				await chmod(candidate, 0o600).catch(() => undefined);
				return persisted;
			}
		} catch {
		}
	}
	const token = randomBytes(32).toString("base64url");
	await mkdir(dirname(path), { recursive: true });
	const temporary = `${path}.${process.pid}.${Date.now()}.tmp`;
	try {
		await writeFile(temporary, `${token}\n`, { encoding: "utf8", mode: 0o600 });
		await chmod(temporary, 0o600);
		await rename(temporary, path);
	} catch (error) {
		await unlink(temporary).catch(() => undefined);
		throw error;
	}
	return token;
}
