/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { invoke, openOne } from "@ninide/platform/electron-api";

export interface CloneRepoRequest {
  repoUrl: string;
  parentDir: string;
  folderName?: string;
}

export interface CloneRepoResponse {
  ok: boolean;
  path?: string;
  folderName?: string;
  error?: string;
}

export interface ConnectSshRequest {
  host: string;
  user?: string;
  port?: number;
  remotePath?: string;
  openTerminal?: boolean;
}

export interface ConnectSshResponse {
  ok: boolean;
  target: string;
  port: number;
  remotePath?: string;
  output?: string;
  error?: string;
  needsInteractiveAuth?: boolean;
  launchedTerminal?: boolean;
}

export function deriveRepoFolderName(repoUrl: string): string {
  const cleaned = repoUrl.trim().replace(/\/+$/, "");
  const lastSegment = cleaned.split(/[/:]/).pop() ?? "";
  return lastSegment.replace(/\.git$/i, "").trim();
}

export async function pickCloneParentDirectory(): Promise<string | null> {
  return openOne({
    directory: true,
    multiple: false,
    title: "Select Clone Destination Folder",
  });
}

export async function cloneRepository(request: CloneRepoRequest): Promise<CloneRepoResponse> {
  return invoke<CloneRepoResponse>("startup:clone-repo", {
    repoUrl: request.repoUrl.trim(),
    parentDir: request.parentDir.trim(),
    ...(request.folderName?.trim() ? { folderName: request.folderName.trim() } : {}),
  });
}

export async function connectViaSsh(request: ConnectSshRequest): Promise<ConnectSshResponse> {
  const parsedPort = typeof request.port === "number" && Number.isFinite(request.port) ? request.port : 22;
  return invoke<ConnectSshResponse>("startup:connect-ssh", {
    host: request.host.trim(),
    ...(request.user?.trim() ? { user: request.user.trim() } : {}),
    port: parsedPort,
    ...(request.remotePath?.trim() ? { remotePath: request.remotePath.trim() } : {}),
    openTerminal: Boolean(request.openTerminal),
  });
}
