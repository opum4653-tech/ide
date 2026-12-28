/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import type { IUpdateProgress } from "../../../../platform/environment/common/update";

export interface DownloadAssetOptions {
  readonly url: string;
  readonly targetDir: string;
  readonly expectedSha256?: string;
  readonly fileNameHint?: string;
  readonly signal?: AbortSignal;
  readonly fetchImpl?: typeof fetch;
  readonly onProgress?: (progress: IUpdateProgress) => void;
}

export interface DownloadAssetResult {
  readonly filePath: string;
  readonly sha256: string;
  readonly totalBytes: number;
}

function sanitizeFileName(rawName: string): string {
  const base = basename(rawName).replace(/[^A-Za-z0-9._-]/g, "_");
  return base && base !== "." && base !== ".." ? base : "updatePackage.bin";
}

export function inferAssetFileName(urlString: string, fallback = "updatePackage.bin"): string {
  try {
    const parsed = new URL(urlString);
    const tail = parsed.pathname.split("/").filter(Boolean).pop();
    if (tail) return sanitizeFileName(tail);
  } catch {
    // Fallback to sanitized default filename.
  }
  return sanitizeFileName(fallback);
}

export async function downloadUpdateAsset(options: DownloadAssetOptions): Promise<DownloadAssetResult> {
  const parsedUrl = new URL(options.url);
  if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
    throw new Error(`Unsupported update download protocol: ${parsedUrl.protocol}`);
  }

  mkdirSync(options.targetDir, { recursive: true });
  const fileName = sanitizeFileName(options.fileNameHint ?? inferAssetFileName(options.url));
  const finalPath = join(options.targetDir, fileName);
  const tempPath = join(options.targetDir, `${fileName}.${Date.now()}.part`);

  const fetchFn = options.fetchImpl ?? fetch;
  const response = await fetchFn(options.url, {
    headers: { Accept: "application/octet-stream, */*" },
    signal: options.signal,
  });
  if (!response.ok || !response.body) {
    throw new Error(`Update download failed with HTTP ${response.status}`);
  }

  const contentLengthHeader = response.headers.get("content-length");
  const parsedTotal = contentLengthHeader ? Number.parseInt(contentLengthHeader, 10) : NaN;
  const totalBytes = Number.isFinite(parsedTotal) && parsedTotal > 0 ? parsedTotal : undefined;

  const hasher = createHash("sha256");
  const writer = createWriteStream(tempPath);
  let downloadedBytes = 0;

  try {
    const reader = response.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      downloadedBytes += value.byteLength;
      hasher.update(value);

      if (!writer.write(value)) {
        await new Promise<void>((resolve, reject) => {
          writer.once("drain", resolve);
          writer.once("error", reject);
        });
      }

      if (options.onProgress) {
        const percent = totalBytes
          ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
          : 0;
        options.onProgress({ downloadedBytes, totalBytes, percent });
      }
    }

    await new Promise<void>((resolve, reject) => {
      writer.end(() => resolve());
      writer.once("error", reject);
    });

    const sha256 = hasher.digest("hex").toLowerCase();
    if (options.expectedSha256) {
      const normalizedExpected = options.expectedSha256.trim().toLowerCase();
      if (normalizedExpected && sha256 !== normalizedExpected) {
        throw new Error(`SHA-256 verification failed: expected ${normalizedExpected}, got ${sha256}`);
      }
    }

    if (existsSync(finalPath)) {
      rmSync(finalPath, { force: true });
    }
    renameSync(tempPath, finalPath);

    options.onProgress?.({
      downloadedBytes,
      totalBytes: totalBytes ?? downloadedBytes,
      percent: 100,
    });

    return {
      filePath: finalPath,
      sha256,
      totalBytes: downloadedBytes,
    };
  } catch (err) {
    writer.destroy();
    try {
      if (existsSync(tempPath)) rmSync(tempPath, { force: true });
    } catch {
      // Ignore cleanup errors during failure handling.
    }
    throw err;
  }
}
