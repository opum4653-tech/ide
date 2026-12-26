/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type SdkErrorCode =
  | "SDK_ERROR"
  | "GUARDRAIL_TRIGGERED"
  | "TIMEOUT"
  | "ABORTED"
  | "WORKSPACE_VIOLATION"
  | "TRANSPORT_ERROR"
  | "INVALID_CONFIG";

export class SdkError extends Error {
  readonly code: SdkErrorCode;
  readonly retryable: boolean;
  readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    options: { code?: SdkErrorCode; retryable?: boolean; cause?: unknown; details?: Record<string, unknown> } = {},
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "SdkError";
    this.code = options.code ?? "SDK_ERROR";
    this.retryable = options.retryable ?? false;
    this.details = options.details;
  }
}

export class SdkGuardrailError extends SdkError {
  readonly guardrailName?: string;

  constructor(message: string, guardrailName?: string, cause?: unknown) {
    super(message, { code: "GUARDRAIL_TRIGGERED", retryable: false, cause, details: guardrailName ? { guardrailName } : undefined });
    this.name = "SdkGuardrailError";
    this.guardrailName = guardrailName;
  }
}

export class SdkTimeoutError extends SdkError {
  readonly timeoutMs: number;

  constructor(timeoutMs: number, message = `SDK run timed out after ${timeoutMs}ms`) {
    super(message, { code: "TIMEOUT", retryable: true, details: { timeoutMs } });
    this.name = "SdkTimeoutError";
    this.timeoutMs = timeoutMs;
  }
}

export class SdkAbortError extends SdkError {
  constructor(message = "SDK run was aborted") {
    super(message, { code: "ABORTED", retryable: false });
    this.name = "SdkAbortError";
  }
}

export class SdkWorkspaceError extends SdkError {
  constructor(message: string, path?: string) {
    super(message, { code: "WORKSPACE_VIOLATION", retryable: false, details: path ? { path } : undefined });
    this.name = "SdkWorkspaceError";
  }
}

export class SdkTransportError extends SdkError {
  readonly status?: number;

  constructor(message: string, status?: number, retryable = true, cause?: unknown) {
    super(message, { code: "TRANSPORT_ERROR", retryable, cause, details: status !== undefined ? { status } : undefined });
    this.name = "SdkTransportError";
    this.status = status;
  }
}
