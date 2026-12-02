/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHmac, timingSafeEqual } from "node:crypto";

export function encodeTokenBody(value: string): string {
	return Buffer.from(value, "utf8").toString("base64url");
}

export function decodeTokenBody(value: string): string | undefined {
	try {
		return Buffer.from(value, "base64url").toString("utf8");
	} catch {
		return undefined;
	}
}

export function tokenSignature(secret: string, body: string): string {
	return createHmac("sha256", secret).update(body).digest("base64url");
}

export function tokenSignatureMatches(expected: string, provided: string): boolean {
	const expectedBytes = Buffer.from(expected);
	const providedBytes = Buffer.from(provided);
	return expectedBytes.length === providedBytes.length && timingSafeEqual(expectedBytes, providedBytes);
}
