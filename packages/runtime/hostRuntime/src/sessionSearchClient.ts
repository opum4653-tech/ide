/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  callSessionSearch,
  callSessionMessage,
  type SearchResult,
  type MessageResult,
} from "./capabilities.ts";
import type { HostProcess } from "./hostProcess.ts";

export interface SessionSearchClient {
  search(query: string, maxResults?: number): Promise<SearchResult>;
  message(sessionId: string, lineNo: number): Promise<MessageResult>;
}

export class HostRuntimeSearchClient implements SessionSearchClient {
  constructor(private readonly host: HostProcess) {}

  async search(query: string, maxResults?: number): Promise<SearchResult> {
    return callSessionSearch(this.host, maxResults !== undefined ? { query, maxResults } : { query });
  }

  async message(sessionId: string, lineNo: number): Promise<MessageResult> {
    return callSessionMessage(this.host, { sessionId, lineNo });
  }
}
