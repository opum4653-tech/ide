/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type BrowserWindow } from "electron";
import { wrapIpcHandler } from "./wrap";
import { agentHost, bindRendererEventEmitter, ensureAgentHostLoaded } from "./agent/agentHostProxy";
import { getActiveHarnessServer, getHarnessServerAddress } from "../localServer/agentServer";
import {
	absolutePath,
	assertPolicyModelAllowed,
	assertPolicySkillUploadAllowed,
	emailComposePayload,
	emailMutationPayload,
	emailRuleSchedule,
	emailSearchPayload,
	emailTagMutationPayload,
	enumValue,
	fromNinsorPermissionMode,
	httpUrl,
	memoryScope,
	modelId,
	normalizePromptContent,
	numberValue,
	openDialogOptions,
	optionalCwd,
	optionalFiniteInteger,
	optionalFiniteNumber,
	optionalNonNegativeIntegerArray,
	optionalString,
	optionalStringArray,
	permissionRules,
	providerId,
	publicPermissionMode,
	recordValue,
	requiredBoolean,
	requiredString,
	requiredStringArray,
	saveDialogOptions,
	stringValue,
	throwWorkspaceIpcError,
	toNinsorPermissionMode,
	writeAllowedRoot,
	type RecordValue,
} from "./validation";

export function registerHarnessIpc(getWindow: () => BrowserWindow | null): void {
		wrapIpcHandler("harness:address", () => getHarnessServerAddress());
		wrapIpcHandler("harness:session-cursors", async () => {
			await ensureAgentHostLoaded();
			return agentHost.getHarnessSessionCursors();
		});
		wrapIpcHandler("harness:session-cursors-set", async (_e, args: unknown) => {
			await ensureAgentHostLoaded();
			return agentHost.setHarnessSessionCursors(args);
		});
		wrapIpcHandler("harness:resume-token", async () => {
			await ensureAgentHostLoaded();
			return agentHost.getHarnessResumeToken();
		});
		wrapIpcHandler("harness:resume-token-set", async (_e, args: unknown) => {
			await ensureAgentHostLoaded();
			const token = args && typeof args === "object" && !Array.isArray(args) && "token" in args
				? (args as { token?: unknown }).token
				: args;
			return agentHost.setHarnessResumeToken(token);
		});
		wrapIpcHandler("harness:recovery-status", async () => {
			const server = getActiveHarnessServer();
			return server ? server.recoveryStatus() : { pending: 0, uncertain: 0, byMethod: {} };
		});
		wrapIpcHandler("harness:recovery-list", async () => runRecoveryMethod("recovery.list", {}));
		wrapIpcHandler("harness:recovery-claim", async (_e, args: unknown) => {
			const payload = recordValue(args, "recovery.claim payload") as Record<string, unknown>;
			return runRecoveryMethod("recovery.claim", payload);
		});
		wrapIpcHandler("harness:recovery-resolve", async (_e, args: unknown) => {
			const payload = recordValue(args, "recovery.resolve payload") as Record<string, unknown>;
			return runRecoveryMethod("recovery.resolve", payload);
		});
		async function runRecoveryMethod(method: "recovery.list" | "recovery.claim" | "recovery.resolve", payload: Record<string, unknown> = {}): Promise<unknown> {
			const server = getActiveHarnessServer();
			if (!server) throw Object.assign(new Error("harness server is not active"), { code: "service-unavailable" });
			const result = await server.dispatchRecoveryMethod(method, payload, { authority: "loopback", caller: "app-ui" });
			if (result && typeof result === "object" && "ok" in result) {
				if ((result as { ok: boolean }).ok) return (result as { value: unknown }).value;
				const error = (result as { error: { code: string; message: string; details?: unknown } }).error;
				throw Object.assign(new Error(error.message), { code: error.code, details: error.details });
			}
			return result;
		}
}
