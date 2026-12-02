/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export { HostProcess } from "./hostProcess.ts";
export type {
  HostNotificationHandler,
  ProcessExitHandler,
  StderrHandler,
  HostProcessOptions,
  HandshakeResult,
} from "./hostProcess.ts";

export { resolveHostBinary } from "./resolveBinary.ts";
export {
  formatRequest,
  readNdjsonFrames,
  type JsonRpcRequest,
  type JsonRpcNotification,
  type JsonRpcResponse,
  type JsonRpcSuccessResponse,
  type JsonRpcErrorResponse,
} from "./protocol.js";

export {
  ErrorCodes,
  PROTOCOL_VERSION,
  DEFAULT_RPC_TIMEOUT_MS,
  HOST_OVERLOAD_RETRY_DELAYS_MS,
  MAX_HOST_STDIN_LINE_BYTES,
  RpcCallError,
  StableErrorCodeNames,
  stripProxyEnv,
} from "@ninide/shared-error-codes";

export {
  callSecretsSet,
  callSecretsGet,
  callSecretsDelete,
  callSecretsList,
  callPermissionsEvaluate,
  callPermissionsReadRules,
  callPermissionsWriteRules,
  callPermissionsReadMode,
  callPermissionsWriteMode,
  callSessionSearch,
  callSessionMessage,
  callSessionSetRoot,
  callWorkspaceSetRoot,
  callWorkspaceResolve,
  callWorkspaceCheck,
  callWorkspaceListIgnored,
  callAuditAppend,
  callAuditTail,
  callModelRoute,
} from "./capabilities.js";
export type {
  SecretMeta,
  SecretSetResult,
  PermissionAction,
  PermissionMode,
  PermissionRule,
  PermissionDecision,
  SearchHit,
  SearchResult,
  MessageResult,
  ResolveResult,
  CheckResult,
  IgnoredEntry,
  AuditEntry,
  AuditOutcome,
  ModelRouteCandidate,
  ModelRouteRequest,
  ModelRouteResult,
} from "./capabilities.js";

export { HostRuntimeSearchClient } from "./sessionSearchClient.ts";
