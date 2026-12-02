/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const ErrorCodes = {
  ParseError: -32700,
  InvalidRequest: -32600,
  MethodNotFound: -32601,
  InvalidParams: -32602,
  InternalError: -32603,

  HostUnavailable: 1001,
  HostOverloaded: 1002,
  SecretNotFound: 1003,
  SecretBackendUnavailable: 1004,
  PermissionDenied: 1005,
  PermissionTimeout: 1006,
  PermissionInvalid: 1007,
  PathOutsideWorkspace: 1008,
  WorkspaceIgnoreError: 1009,
  AuditAppendFailed: 1010,
  AuditExhausted: 1011,
  SessionSearchFailed: 1012,
  DbMigrationRequired: 1013,
  HandshakeFailed: 1014,
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];

export const StableErrorCodeNames: Record<number, string> = {
  [-32700]: "PARSE_ERROR",
  [-32600]: "INVALID_REQUEST",
  [-32601]: "METHOD_NOT_FOUND",
  [-32602]: "INVALID_PARAMS",
  [-32603]: "INTERNAL_ERROR",

  [1001]: "HOST_UNAVAILABLE",
  [1002]: "HOST_OVERLOADED",
  [1003]: "SECRET_NOT_FOUND",
  [1004]: "SECRET_BACKEND_UNAVAILABLE",
  [1005]: "PERMISSION_DENIED",
  [1006]: "PERMISSION_TIMEOUT",
  [1007]: "PERMISSION_INVALID",
  [1008]: "PATH_OUTSIDE_WORKSPACE",
  [1009]: "WORKSPACE_IGNORE_ERROR",
  [1010]: "AUDIT_APPEND_FAILED",
  [1011]: "AUDIT_EXHAUSTED",
  [1012]: "SESSION_SEARCH_FAILED",
  [1013]: "DB_MIGRATION_REQUIRED",
  [1014]: "HANDSHAKE_FAILED",
};

export const PROTOCOL_VERSION = 1;

export const DEFAULT_RPC_TIMEOUT_MS = 130_000;

export const HOST_OVERLOAD_RETRY_DELAYS_MS = [50, 100, 200, 400] as const;

export const MAX_HOST_STDIN_LINE_BYTES = 1_048_576;

export function stripProxyEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) {

    if (/proxy$/i.test(k)) {
      continue;
    }
    out[k] = v;
  }
  return out;
}

export class RpcCallError extends Error {
  readonly code: number;
  readonly errorCode: string;
  readonly data?: unknown;

  constructor(message: string, code: number, errorCode: string, data?: unknown) {
    super(message);
    this.name = "RpcCallError";
    this.code = code;
    this.errorCode = errorCode;
    this.data = data;
  }

  isHostOverloaded(): boolean {
    return this.code === ErrorCodes.HostOverloaded || this.errorCode === "HOST_OVERLOADED";
  }
}
