/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { dataRoot } from "@app/storage";
import type { LibraryMediaItem, LibraryMediaKind, LibraryMediaSource } from "@app/sharedTypes";

const ID_PATTERN = /^med-[0-9a-f-]{36}$/;
const MAX_MEDIA_BYTES = 64 * 1024 * 1024;

const EXT_BY_TYPE: Record<string, string> = {
	"image/png": "png",
	"image/jpeg": "jpg",
	"image/webp": "webp",
	"image/gif": "gif",
	"image/svg+xml": "svg",
	"video/mp4": "mp4",
	"video/webm": "webm",
};

function mediaKind(mediaType: string): LibraryMediaKind | null {
	if (mediaType.startsWith("image/") && EXT_BY_TYPE[mediaType]) return "image";
	if (mediaType.startsWith("video/") && EXT_BY_TYPE[mediaType]) return "video";
	return null;
}

function toBase64(value: string): string | null {
	if (value.startsWith("data:")) {
		const comma = value.indexOf(",");
		return comma >= 0 ? value.slice(comma + 1) : null;
	}
	return value;
}

function cleanName(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const leaf = value
		.slice(Math.max(value.lastIndexOf("/"), value.lastIndexOf("\\")) + 1)
		.replace(/[\u0000-\u001f\u007f]/gu, "")
		.trim()
		.slice(0, 180);
	return leaf || undefined;
}

function parseItem(raw: unknown): LibraryMediaItem | null {
	if (!raw || typeof raw !== "object") return null;
	const value = raw as Partial<LibraryMediaItem>;
	if (typeof value.id !== "string" || !ID_PATTERN.test(value.id)) return null;
	if (value.kind !== "image" && value.kind !== "video") return null;
	if (value.source !== "upload" && value.source !== "generated") return null;
	if (typeof value.mediaType !== "string" || typeof value.createdAt !== "string") return null;
	return {
		id: value.id,
		kind: value.kind,
		source: value.source,
		mediaType: value.mediaType,
		...(typeof value.name === "string" && value.name ? { name: value.name } : {}),
		bytes: typeof value.bytes === "number" ? value.bytes : 0,
		sha256: typeof value.sha256 === "string" ? value.sha256 : "",
		createdAt: value.createdAt,
		...(typeof value.sessionId === "string" && value.sessionId ? { sessionId: value.sessionId } : {}),
	};
}

export class MediaLibraryStore {
	constructor(private readonly root: string, private readonly maxBytes = MAX_MEDIA_BYTES) {}

	private filePath(id: string): string {
		return join(this.root, `${id}.dat`);
	}

	private metaPath(id: string): string {
		return join(this.root, `${id}.json`);
	}

	async list(): Promise<LibraryMediaItem[]> {
		let names: string[];
		try {
			names = await readdir(this.root);
		} catch {
			return [];
		}
		const items: LibraryMediaItem[] = [];
		for (const name of names) {
			if (!name.endsWith(".json")) continue;
			try {
				const item = parseItem(JSON.parse(await readFile(join(this.root, name), "utf8")));
				if (item) items.push(item);
			} catch {
				// Skip unreadable metadata entries.
			}
		}
		return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
	}

	async save(input: {
		source: LibraryMediaSource;
		mediaType: string;
		data: string;
		name?: string;
		sessionId?: string;
	}): Promise<LibraryMediaItem | null> {
		const mediaType = input.mediaType.toLowerCase();
		const kind = mediaKind(mediaType);
		if (!kind) return null;
		const normalized = input.data.replace(/\s+/gu, "");
		if (!normalized || normalized.length % 4 === 1 || !/^[A-Za-z0-9+/]*={0,2}$/u.test(normalized)) return null;
		const bytes = Buffer.from(normalized, "base64");
		if (bytes.length === 0 || bytes.length > this.maxBytes) return null;
		const sha256 = createHash("sha256").update(bytes).digest("hex");
		const existing = (await this.list()).find((item) => item.sha256 === sha256);
		if (existing) return existing;
		const id = `med-${randomUUID()}`;
		const name = cleanName(input.name);
		const item: LibraryMediaItem = {
			id,
			kind,
			source: input.source,
			mediaType,
			...(name ? { name } : {}),
			bytes: bytes.length,
			sha256,
			createdAt: new Date().toISOString(),
			...(input.sessionId ? { sessionId: input.sessionId } : {}),
		};
		await mkdir(this.root, { recursive: true, mode: 0o700 });
		const tmpData = `${this.filePath(id)}.${process.pid}.${randomUUID()}.tmp`;
		const tmpMeta = `${this.metaPath(id)}.${process.pid}.${randomUUID()}.tmp`;
		try {
			await writeFile(tmpData, bytes, { mode: 0o600 });
			await rename(tmpData, this.filePath(id));
			await writeFile(tmpMeta, `${JSON.stringify(item)}\n`, { mode: 0o600 });
			await rename(tmpMeta, this.metaPath(id));
			return item;
		} finally {
			await rm(tmpData, { force: true }).catch(() => undefined);
			await rm(tmpMeta, { force: true }).catch(() => undefined);
		}
	}

	async read(id: string): Promise<{ item: LibraryMediaItem; data: Buffer }> {
		if (!ID_PATTERN.test(id)) throw Object.assign(new Error("media id is invalid"), { code: "bad-request" });
		let item: LibraryMediaItem | null = null;
		try {
			item = parseItem(JSON.parse(await readFile(this.metaPath(id), "utf8")));
		} catch {
			item = null;
		}
		if (!item) throw Object.assign(new Error(`media not found: ${id}`), { code: "lookup-not-found" });
		const data = await readFile(this.filePath(id));
		return { item, data };
	}

	async remove(id: string): Promise<boolean> {
		if (!ID_PATTERN.test(id)) return false;
		const existed = await readFile(this.metaPath(id)).then(() => true).catch(() => false);
		await rm(this.metaPath(id), { force: true });
		await rm(this.filePath(id), { force: true });
		return existed;
	}
}

let defaultStore: MediaLibraryStore | null = null;

export function mediaLibrary(): MediaLibraryStore {
	if (!defaultStore) defaultStore = new MediaLibraryStore(join(dataRoot(), "media"));
	return defaultStore;
}

export function resetMediaLibraryForTests(root?: string): void {
	defaultStore = root ? new MediaLibraryStore(root) : null;
}

type MediaPart = {
	type?: unknown;
	mediaType?: unknown;
	mimeType?: unknown;
	data?: unknown;
	name?: unknown;
};

export async function captureMediaParts(
	parts: readonly unknown[],
	source: LibraryMediaSource,
	sessionId?: string,
): Promise<void> {
	for (const part of parts) {
		if (!part || typeof part !== "object") continue;
		const value = part as MediaPart;
		if (value.type !== "image" && value.type !== "file") continue;
		const mediaType = String(value.mediaType ?? value.mimeType ?? "").toLowerCase();
		if (!mediaKind(mediaType)) continue;
		if (typeof value.data !== "string") continue;
		const data = toBase64(value.data);
		if (!data) continue;
		await mediaLibrary()
			.save({ source, mediaType, data, name: cleanName(value.name), sessionId })
			.catch(() => undefined);
	}
}

export function captureGeneratedMedia(value: unknown, sessionId?: string): void {
	const seen = new Set<unknown>();
	let saved = 0;
	const visit = (node: unknown, depth: number): void => {
		if (!node || typeof node !== "object" || depth > 6 || saved >= 8) return;
		if (seen.has(node)) return;
		seen.add(node);
		if (Array.isArray(node)) {
			for (const child of node) visit(child, depth + 1);
			return;
		}
		const record = node as Record<string, unknown>;
		if (record.type === "image" && typeof record.data === "string") {
			const mediaType = String(record.mimeType ?? record.mediaType ?? "image/png").toLowerCase();
			const data = toBase64(record.data);
			if (data && mediaKind(mediaType)) {
				saved += 1;
				void mediaLibrary()
					.save({ source: "generated", mediaType, data, name: cleanName(record.name), sessionId })
					.catch(() => undefined);
			}
			return;
		}
		for (const key of Object.keys(record)) visit(record[key], depth + 1);
	};
	visit(value, 0);
}
