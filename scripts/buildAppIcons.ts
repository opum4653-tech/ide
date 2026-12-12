#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Buffer } from "node:buffer";

const root = fileURLToPath(new URL("..", import.meta.url));
const sourcePng = join(root, "build", "icon.png");
if (!existsSync(sourcePng)) {
  console.error(`[icons] source missing: ${sourcePng}`);
  process.exit(1);
}

function pngSize(buffer) {
  if (buffer.readUInt32BE(12) !== 0x49484452) throw new Error("not a PNG IHDR");
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function packIco(entries) {
   
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  const directorySize = 16 * entries.length;
  let offset = header.length + directorySize;
  const directoryChunks = [];
  const payloadChunks = [];
  for (const entry of entries) {
    const { size, png } = entry;
    const dir = Buffer.alloc(16);
    dir.writeUInt8(size >= 256 ? 0 : size, 0);  
    dir.writeUInt8(size >= 256 ? 0 : size, 1);  
    dir.writeUInt8(0, 2);  
    dir.writeUInt8(0, 3);  
    dir.writeUInt16LE(1, 4);  
    dir.writeUInt16LE(32, 6);  
    dir.writeUInt32LE(png.length, 8);  
    dir.writeUInt32LE(offset, 12);  
    offset += png.length;
    directoryChunks.push(dir);
    payloadChunks.push(png);
  }
  return Buffer.concat([header, ...directoryChunks, ...payloadChunks]);
}

async function main() {
  const source = readFileSync(sourcePng);
  const { width } = pngSize(source);
  if (width < 1024) {
    console.warn(`[icons] source is ${width}px — expect >= 1024 for best quality`);
  }

  if (process.platform !== "darwin") {
    console.log("[icons] skip icon.ico / icon.icns (sips & iconutil require macOS)");
    return;
  }

  const work = mkdtempSync(join(tmpdir(), "ob-icons-"));
  try {
    const icoSizes = [256, 128, 64, 48, 32, 16];
    const entries = [];
    for (const size of icoSizes) {
      const resized = join(work, `icon-${size}.png`);
      execFileSync("sips", ["-z", String(size), String(size), sourcePng, "--out", resized], { stdio: "pipe" });
      entries.push({ size, png: readFileSync(resized) });
    }
    writeFileSync(join(root, "build", "icon.ico"), packIco(entries));
    console.log("[icons] wrote build/icon.ico");
  } finally {
    rmSync(work, { recursive: true, force: true });
  }

  const iconset = join(work, "icon.iconset");
  mkdirSync(iconset, { recursive: true });
  const icnsSpecs = [
    ["icon_16x16.png", 16],
    ["icon_16x16@2x.png", 32],
    ["icon_32x32.png", 32],
    ["icon_32x32@2x.png", 64],
    ["icon_128x128.png", 128],
    ["icon_128x128@2x.png", 256],
    ["icon_256x256.png", 256],
    ["icon_256x256@2x.png", 512],
    ["icon_512x512.png", 512],
    ["icon_512x512@2x.png", 1024],
  ];
  for (const [name, size] of icnsSpecs) {
    const out = join(iconset, name);
    execFileSync("sips", ["-z", String(size), String(size), sourcePng, "--out", out], { stdio: "pipe" });
  }
  execFileSync("iconutil", ["-c", "icns", iconset, "-o", join(root, "build", "icon.icns")], { stdio: "pipe" });
  console.log("[icons] wrote build/icon.icns");
}

main().catch((error) => {
  console.error("[icons] failed:", error);
  process.exit(1);
});
