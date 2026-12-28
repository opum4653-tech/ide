/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

declare global {
  interface Window {
    api: {
      pi: NinsorAgentBridgeClient;
    };
  }
}

export interface NinsorAgentSkillRecord {
  name: string;
  description: string;
  filePath: string;
  baseDir: string;
  sourceInfo?: { kind: string; path?: string };
  disableModelInvocation?: boolean;
  [key: string]: unknown;
}

export interface ParseFrontmatterResult {
  frontmatter: Record<string, unknown>;
  body: string;
}

export interface LoadSkillsPayload {
  skills: NinsorAgentSkillRecord[];
  diagnostics: Array<{ severity: string; message: string }>;
}

export interface ResizeImagePayload {
   
  data: string;
   
  mimeType: string;
   
  originalWidth?: number;
  originalHeight?: number;
   
  width?: number;
  height?: number;
   
  wasResized?: boolean;
   
  note?: string;
}

export interface NinsorAgentBridgeTextApi {
  parseFrontmatter(content: string): Promise<ParseFrontmatterResult>;
  stripFrontmatter(content: string): Promise<string>;
  truncateHead(content: string, opts?: { maxLines?: number; maxBytes?: number }): Promise<string>;
  truncateTail(content: string, opts?: { maxLines?: number; maxBytes?: number }): Promise<string>;
  truncateLine(content: string, opts?: { maxLines?: number; maxBytes?: number }): Promise<string>;
  generateDiff(oldStr: string, newStr: string, opts?: { filePath?: string; context?: number }): Promise<string>;
  generatePatch(oldStr: string, newStr: string, opts?: { filePath?: string; context?: number }): Promise<string>;
}

export interface NinsorAgentBridgeImageApi {
  detectMime(filePath: string): Promise<string | null>;
  resize(
    bytes: Uint8Array,
    mimeType: string,
    opts?: { maxWidth?: number; maxHeight?: number; maxBytes?: number; jpegQuality?: number },
  ): Promise<ResizeImagePayload | null>;
  resizeFile(
    filePath: string,
    opts?: { maxWidth?: number; maxHeight?: number; maxBytes?: number; jpegQuality?: number },
  ): Promise<ResizeImagePayload | null>;
  convertToPng(base64Data: string, mimeType: string): Promise<{ data: string; mimeType: string } | null>;
}

export interface NinsorAgentBridgeSkillsApi {
  load(opts?: { cwd?: string; agentDir?: string; skillPaths?: string[]; includeDefaults?: boolean }): Promise<LoadSkillsPayload>;
  loadFromDir(dir: string, source: string): Promise<LoadSkillsPayload>;
  formatForPrompt(skills: NinsorAgentSkillRecord[], fileReadTool?: "read" | "bash"): Promise<string>;
}

export interface NinsorAgentBridgeClient {
  text: NinsorAgentBridgeTextApi;
  image: NinsorAgentBridgeImageApi;
  skills: NinsorAgentBridgeSkillsApi;
}

export function getNinsorBridge(): NinsorAgentBridgeClient | null {
  if (typeof window === "undefined") return null;
  const api = (window as unknown as { api?: { pi?: NinsorAgentBridgeClient } }).api;
  return api?.pi ?? null;
}

export function requireNinsorBridge(): NinsorAgentBridgeClient {
  const bridge = getNinsorBridge();
  if (!bridge) {
    throw new Error("pi-bridge is not available — preload bridge missing window.api.pi");
  }
  return bridge;
}
