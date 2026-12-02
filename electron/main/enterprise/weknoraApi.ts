/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface WeKnoraKnowledgeBaseEntry {
  id: string;
  name: string;
  type?: string;
  description?: string;
  tenantId?: number;
  updatedAt?: string;
}

export interface WeKnoraStatus {
  configured: boolean;
  reason?: string;
}

export interface WeKnoraReference {
  id?: string;
  content?: string;
  knowledgeId?: string;
  knowledgeTitle?: string;
  score?: number;
}

export interface WeKnoraAnswer {
  sessionId: string;
  answer: string;
  references: WeKnoraReference[];
}
