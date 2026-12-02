/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface EmailActionCandidateInput {
  subject: string;
  body: string;
  messages: Array<{ id: string; from?: string; date?: string; text?: string; snippet?: string }>;
  phrases?: readonly string[];
  baseDate?: Date;
  now?: Date;
}

export type EmailActionCandidateSource =
  | "llm-phrase"
  | "heuristic-imperative"
  | "heuristic-deadline";

export interface EmailActionCandidate {
  content: string;
  owner?: string;
  dueAt?: string;
  messageId: string;
  citations: Array<{
    messageId: string;
    from?: string;
    date?: string;
    quote?: string;
  }>;
  confidence: number;
  source: EmailActionCandidateSource;
}
