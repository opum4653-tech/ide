/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from ByteDance DeerFlow (`deerflow/agents/middlewares/tool_receipt_middleware.py` & `receipt_verification.py`):
 *  Copyright (c) 2025 ByteDance Ltd. and/or its affiliates — MIT License.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";

export interface ToolReceipt {
  receiptId: string;
  sessionId: string;
  toolName: string;
  argsHash: string;
  isError: boolean;
  targetPaths: string[];
  outputHash: string;
  timestamp: number;
}

export class ToolReceiptStore {
  private readonly bySession = new Map<string, ToolReceipt[]>();
  private readonly maxPerSession = 300;
  private readonly maxSessions = 64;

  record(input: {
    sessionId: string;
    toolName: string;
    args: unknown;
    outputText: string;
    isError: boolean;
    targetPaths?: string[];
  }): ToolReceipt {
    const argsHash = createHash("sha256")
      .update(JSON.stringify(input.args ?? null))
      .digest("hex")
      .slice(0, 16);
    const outputHash = createHash("sha256")
      .update(input.outputText ?? "")
      .digest("hex")
      .slice(0, 16);
    const receipt: ToolReceipt = {
      receiptId: `rcpt_${Date.now().toString(36)}_${argsHash.slice(0, 8)}`,
      sessionId: input.sessionId,
      toolName: input.toolName,
      argsHash,
      isError: input.isError,
      targetPaths: (input.targetPaths ?? []).slice(0, 16),
      outputHash,
      timestamp: Date.now(),
    };
    const list = this.bySession.get(input.sessionId) ?? [];
    list.push(receipt);
    if (list.length > this.maxPerSession) {
      list.splice(0, list.length - this.maxPerSession);
    }
    this.bySession.set(input.sessionId, list);
    while (this.bySession.size > this.maxSessions) {
      const oldest = this.bySession.keys().next().value;
      if (!oldest) break;
      this.bySession.delete(oldest);
    }
    return receipt;
  }

  clearSession(sessionId: string): void {
    this.bySession.delete(sessionId);
  }

  dispose(): void {
    this.bySession.clear();
  }

  getReceipts(sessionId: string): ToolReceipt[] {
    return [...(this.bySession.get(sessionId) ?? [])];
  }

  hasSuccessfulMutationReceipt(sessionId: string, pathSubstring?: string): boolean {
    const receipts = this.bySession.get(sessionId) ?? [];
    return receipts.some(
      (r) =>
        !r.isError &&
        (!pathSubstring || r.targetPaths.some((p) => p.includes(pathSubstring))),
    );
  }
}
