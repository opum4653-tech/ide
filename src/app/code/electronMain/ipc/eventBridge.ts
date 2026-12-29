/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain, type BrowserWindow } from "electron";
import { createRpcId, parseRpcMessage, rpcError, rpcValue, RpcId, serverResponse } from "@app/pluginHost";
import { sendSafe } from "../collaboration/sendSafe";
import { createNinsorStreamTransport } from "./agent/streamTransport";
import { buildToolDiffContents } from "../../../platform/agent/node/sessions/diffBuilder";
import { getCachedToolBeforeSnapshots } from "../../../platform/agent/node/sessions/rewindSnapshot";
import { clampStreamingToolOutput } from "../../../platform/agent/node/sessions/streamingOutput";
import { agentHost, bindRendererEventEmitter, ensureAgentHostLoaded } from "./agent/agentHostProxy";
import { slotManager } from "../agent/slotManager";
import { dispatchTypedRpc } from "./typedRpc";
import { recordValue, requiredString } from "./validation";
import { bindDomainEventWindow } from "./domainEvents";
import { createWorkspaceWatcher } from "../window/workspaceWatcher";

const TERMINAL_TOOL_NAME_RE = /^(run_terminal_command|bash|powershell|pwsh|execute_command|shell|terminal|apply_command|ptySpawn|ptySend|ptyRead|bgStart)$/i;

function isInteractionResponse(value: unknown, method: string): boolean {
	if (!value || typeof value !== "object" || Array.isArray(value)) return false;
	const response = value as Record<string, unknown>;
	if (response.cancelled !== undefined && typeof response.cancelled !== "boolean") return false;
	if (method === "session.permission") return response.optionId === undefined || typeof response.optionId === "string";
	if (response.answers !== undefined && (!response.answers || typeof response.answers !== "object" || Array.isArray(response.answers))) return false;
	if (response.annotations !== undefined && (!response.annotations || typeof response.annotations !== "object" || Array.isArray(response.annotations))) return false;
	return true;
}

function uiInteractionValue(value: unknown, method: string): string | boolean | { decision: "allow_always" } | { answers: Record<string, string | string[]>; annotations: Record<string, { preview?: string; notes?: string }> } | undefined {
	if (method === "session.permission") {
		if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
		const response = value as Record<string, unknown>;
		if (response.cancelled === true || response.optionId === "deny") return false;
		if (response.optionId === "allow_always") return { decision: "allow_always" };
		return response.optionId === "allow" ? true : false;
	}
	if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
	const response = value as Record<string, unknown>;
	const answers = response.answers && typeof response.answers === "object" && !Array.isArray(response.answers)
		? Object.fromEntries(Object.entries(response.answers).filter(([, item]) => typeof item === "string" || (Array.isArray(item) && item.every((entry) => typeof entry === "string")))) as Record<string, string | string[]>
		: {};
	const annotations = response.annotations && typeof response.annotations === "object" && !Array.isArray(response.annotations)
		? response.annotations as Record<string, { preview?: string; notes?: string }>
		: {};
	return { answers, annotations };
}

function extractToolResultText(value: unknown): string {
	if (value == null) return "";
	if (typeof value === "string") return value;
	if (typeof value === "object") {
		const record = value as Record<string, unknown>;
		if (Array.isArray(record.content)) {
			const text = record.content
				.map((item) => {
					if (typeof item === "string") return item;
					if (item && typeof item === "object" && typeof (item as { text?: unknown }).text === "string") {
						return (item as { text: string }).text;
					}
					return "";
				})
				.filter(Boolean)
				.join("\n");
			if (text) return text;
		}
		if (typeof record.output === "string") return record.output;
		if (typeof record.stdout === "string" || typeof record.stderr === "string") {
			return [record.stdout, record.stderr].filter((part): part is string => typeof part === "string" && part.length > 0).join("\n");
		}
	}
	try {
		return JSON.stringify(value);
	} catch {
		return String(value);
	}
}

export function registerRpcAndEventBridge(getWindow: () => BrowserWindow | null): void {
	bindDomainEventWindow(getWindow);
	const workspaceWatcher = createWorkspaceWatcher(getWindow);
	const pendingServerRequests = new Map<string, { method: string; timer?: ReturnType<typeof setTimeout> }>();
	void import("../collaboration/collaborationRuntime").then(({ collaborationRuntime }) => {
		collaborationRuntime.onUpdate((update) => {
			const win = getWindow();
			if (!win || win.isDestroyed()) return;
			sendSafe(win, "app://collaboration-update", update);
		});
	});
	const emitServerRequest = (method: string, payload: unknown, prefix: string, requestedRpcId?: string): void => {
		const win = getWindow();
		if (!win || win.isDestroyed()) return;
		const rpcId = requestedRpcId ? RpcId(requestedRpcId) : createRpcId(prefix);
		const isUserInteractive = method === "session.permission" || method === "session.question";
		const timer = isUserInteractive
			? undefined
			: setTimeout(() => {
				const pending = pendingServerRequests.get(rpcId);
				if (!pending) return;
				pendingServerRequests.delete(rpcId);
			}, 30_000);
		timer?.unref?.();
		pendingServerRequests.set(rpcId, { method, timer });
		sendSafe(win, "dsh://rpc", { type: "server-request", rpcId, method, payload });
	};
	const ninsorAgentStream = createNinsorStreamTransport({
		onPostError: (events) => {
			const win = getWindow();
			if (!win || win.isDestroyed()) return;
			for (const payload of events) {
				sendSafe(win, "pi://update", payload);
			}
		},
	});
	ipcMain.handle("agent:stream-port", (event) => {
		if (!event.senderFrame || event.senderFrame !== getWindow()?.webContents.mainFrame) {
			throw new Error("pi stream port is only available to the main frame");
		}
		const win = getWindow();
		if (!win || win.isDestroyed()) return { attached: false };
		ninsorAgentStream.attach(win);
		return { attached: true };
	});
	if (process.env.APP_STREAM_SMOKE === "1") {
		ipcMain.handle("stream-smoke:publish", (_event, payload) => {
			ninsorAgentStream.publish(payload);
			return { ok: true };
		});
	}
	ipcMain.handle("dsh:remote-register", async (_e, args: unknown) => {
		await agentHost.waitUntilReady();
		return agentHost.registerRemote(args);
	});
	ipcMain.handle("dsh:remote-unregister", async (_e, args: unknown) => {
		const input = recordValue(args, "DeepSeek remote unregister payload");
		const packageName = input.package === undefined
			? requiredString(input.packageName, "packageName")
			: requiredString(input.package, "package");
		return agentHost.unregisterRemote(packageName);
	});
	ipcMain.handle("dsh:remote", async (_e, args: unknown) => {
		try {
			return rpcValue(await agentHost.invokeRemote(args));
		} catch (error) {
			return rpcError(error);
		}
	});
	ipcMain.handle("dsh:rpc", async (_e, args: unknown) => {
		let message: ReturnType<typeof parseRpcMessage>;
		try {
			message = parseRpcMessage(args);
		} catch (error) {
			const rpcId = args && typeof args === "object" && typeof (args as { rpcId?: unknown }).rpcId === "string"
				? (args as { rpcId: string }).rpcId : createRpcId("invalid");
			return serverResponse(rpcId, rpcError(error, "bad-request"));
		}
		if (message.type === "client-response") {
			const pending = pendingServerRequests.get(message.rpcId);
			if (!pending) return { accepted: false, reason: "not-pending", rpcId: message.rpcId };
			if ((pending.method === "session.permission" || pending.method === "session.question")
				&& message.result.ok && !isInteractionResponse(message.result.value, pending.method)) {
				return { accepted: false, reason: "bad-response", rpcId: message.rpcId };
			}
			if (pending.timer) clearTimeout(pending.timer);
			pendingServerRequests.delete(message.rpcId);
			if (pending.method === "session.permission" || pending.method === "session.question") {
				if (!message.result.ok) {
					return { accepted: false, reason: "transport-error", rpcId: message.rpcId };
				}
				const uiValue = uiInteractionValue(message.result.value, pending.method);
				if (!agentHost.resolveUiRequest(message.rpcId, uiValue)) return { accepted: false, reason: "bad-response", rpcId: message.rpcId };
			}
			return { accepted: true, rpcId: message.rpcId };
		}
		if (message.type !== "client-request") {
			return serverResponse(message.rpcId, rpcError(new Error("dsh:rpc accepts client-request messages only"), "bad-request"));
		}
		try {
			return serverResponse(message.rpcId, rpcValue(await dispatchTypedRpc(message)));
		} catch (error) {
			return serverResponse(message.rpcId, rpcError(error));
		}
	});

	let agentHostListenersBound = false;
	const bindActiveBuiltinHostListeners = () => {
		if (agentHostListenersBound) return;
		agentHostListenersBound = true;
		void (async () => {
			await ensureAgentHostLoaded();
			const activeToolMeta = new Map<string, { toolName: string; args: unknown; startedAt: number }>();
		const unsubHostEvent = agentHost.onEvent((event: any) => {
			const win = getWindow();
			if (!win || win.isDestroyed()) return;
			const sessionId = (event as { sessionId?: string }).sessionId ?? agentHost.getSession()?.sessionId ?? "";
			const emitNinsorUpdate = (payloadToSend: unknown) => {
				if (ninsorAgentStream.isAttached()) {
					ninsorAgentStream.publish(payloadToSend);
				} else {
					sendSafe(win, "pi://update", payloadToSend);
				}
			};
			sendSafe(win, "app://agent-event", event);
			const payload = event as unknown as Record<string, any>;
			if (payload.type === "tool_execution_start") {
				const startToolName = String(payload.toolName ?? "");
				if (startToolName === "setFocus") {
					const rawFocus = (payload.args as { focus?: unknown } | undefined)?.focus;
					if (typeof rawFocus === "string" && rawFocus.trim()) {
						emitNinsorUpdate({ sessionId, type: "focus_update", focus: rawFocus.trim() });
					}
					return;
				}
				const startedAt = Date.now();
				if (typeof payload.toolCallId === "string") {
					activeToolMeta.set(payload.toolCallId, { toolName: startToolName, args: payload.args, startedAt });
				}
				emitNinsorUpdate({ sessionId, type: "tool_call", toolCallId: payload.toolCallId, title: payload.toolName, kind: payload.toolName, status: "in_progress", rawInput: payload.args, content: [], startedAt });
			}
			if (payload.type === "tool_execution_update") {
				emitNinsorUpdate({
					sessionId,
					type: "tool_call_update",
					toolCallId: payload.toolCallId,
					update: { partial: true, partialResult: clampStreamingToolOutput(payload.partialResult) },
				});
			}
			if (payload.type === "tool_execution_end") {
				const meta = typeof payload.toolCallId === "string" ? activeToolMeta.get(payload.toolCallId) : undefined;
				if (typeof payload.toolCallId === "string") activeToolMeta.delete(payload.toolCallId);
				const toolName = String(payload.toolName ?? meta?.toolName ?? "");
				const details =
					payload.result && typeof payload.result === "object" && !Array.isArray(payload.result)
						? ((payload.result as { details?: Record<string, unknown> }).details ?? {})
						: {};
				if (toolName === "setFocus") {
					const focusText = typeof details.focus === "string" ? details.focus.trim() : "";
					if (focusText) {
						emitNinsorUpdate({ sessionId, type: "focus_update", focus: focusText });
					}
					return;
				}
				const argsObj = (meta?.args && typeof meta.args === "object" ? meta.args : {}) as Record<string, unknown>;
				const resultText = payload.result !== undefined ? extractToolResultText(payload.result) : "";
				let content: unknown[] = [];
				if (TERMINAL_TOOL_NAME_RE.test(toolName)) {
					const cmdText =
						typeof argsObj.command === "string"
							? argsObj.command
							: typeof argsObj.cmd === "string"
								? argsObj.cmd
								: typeof argsObj.input === "string"
									? argsObj.input
									: typeof details.title === "string"
										? details.title
										: undefined;
					const ptySessionId =
						typeof details.id === "string" && details.id.trim()
							? details.id.trim()
							: typeof argsObj.id === "string" && argsObj.id.trim()
								? argsObj.id.trim()
								: undefined;
					const fullOutputPath =
						typeof details.fullOutputPath === "string" && details.fullOutputPath.trim()
							? details.fullOutputPath.trim()
							: undefined;
					const cwdVal =
						typeof details.cwd === "string" && details.cwd.trim()
							? details.cwd.trim()
							: typeof argsObj.cwd === "string" && argsObj.cwd.trim()
								? argsObj.cwd.trim()
								: undefined;
					const exitCodeVal =
						typeof details.exitCode === "number" && Number.isFinite(details.exitCode)
							? details.exitCode
							: undefined;
					content = [
						{
							type: "command_output",
							...(cmdText ? { command: cmdText } : {}),
							output: resultText,
							...(exitCodeVal !== undefined ? { exitCode: exitCodeVal } : {}),
							...(cwdVal ? { cwd: cwdVal } : {}),
							...(ptySessionId ? { ptySessionId } : {}),
							...(fullOutputPath ? { fullOutputPath } : {}),
						},
					];
				} else {
					const toolCallId = typeof payload.toolCallId === "string" ? payload.toolCallId : "";
					const sessionCwd = agentHost.getSessionCwd(sessionId);
					const beforeSnapshots = getCachedToolBeforeSnapshots(sessionId, toolCallId);
					const diffContents = payload.isError
						? []
						: buildToolDiffContents({
							toolName,
							args: meta?.args,
							result: payload.result,
							cwd: sessionCwd,
							beforeSnapshots,
						});
					if (diffContents.length > 0) {
						content = [...diffContents, ...(resultText ? [{ type: "text", text: resultText }] : [])];
					} else if (payload.result !== undefined) {
						content = [{ type: "text", text: resultText }];
					}
				}
				const metaUpdate: Record<string, unknown> = {};
				if (typeof details.actionSummary === "string" && details.actionSummary.trim()) {
					metaUpdate.actionSummary = details.actionSummary;
				}
				if (details.securityRisk === "low" || details.securityRisk === "medium" || details.securityRisk === "high") {
					metaUpdate.securityRisk = details.securityRisk;
				}
				if (typeof details.securityReason === "string" && details.securityReason.trim()) {
					metaUpdate.securityReason = details.securityReason;
				}
				const lineRangeDetail =
					details.lineRange && typeof details.lineRange === "object" && !Array.isArray(details.lineRange)
						? (details.lineRange as { startLine?: unknown; endLine?: unknown })
						: undefined;
				if (
					typeof lineRangeDetail?.startLine === "number" &&
					Number.isFinite(lineRangeDetail.startLine) &&
					lineRangeDetail.startLine >= 1
				) {
					metaUpdate.lineRange = {
						startLine: Math.floor(lineRangeDetail.startLine),
						...(typeof lineRangeDetail.endLine === "number" &&
						Number.isFinite(lineRangeDetail.endLine) &&
						lineRangeDetail.endLine >= lineRangeDetail.startLine
							? { endLine: Math.floor(lineRangeDetail.endLine) }
							: {}),
					};
				}
				const completedAt = typeof details.completedAt === "number" && Number.isFinite(details.completedAt)
					? details.completedAt
					: Date.now();
				const startedAt = typeof details.startedAt === "number" && Number.isFinite(details.startedAt)
					? details.startedAt
					: meta?.startedAt;
				const durationMs = typeof details.durationMs === "number" && Number.isFinite(details.durationMs)
					? Math.max(0, details.durationMs)
					: startedAt !== undefined
						? Math.max(0, completedAt - startedAt)
						: undefined;
				if (startedAt !== undefined) metaUpdate.startedAt = startedAt;
				metaUpdate.completedAt = completedAt;
				if (durationMs !== undefined) metaUpdate.durationMs = durationMs;
				const update = {
					sessionId,
					type: "tool_call_update",
					toolCallId: payload.toolCallId,
					status: payload.isError ? "failed" : "completed",
					content,
					...(startedAt !== undefined ? { startedAt } : {}),
					completedAt,
					...(durationMs !== undefined ? { durationMs } : {}),
					...(Object.keys(metaUpdate).length > 0 ? { update: metaUpdate } : {}),
				};
				emitNinsorUpdate(update);
			}
		});
		const unsubPluginEvent = agentHost.onPluginEvent((event: any) => {
			const win = getWindow();
			if (!win || win.isDestroyed()) return;
			const payload = event.payload;
			const activeCwd = agentHost.getCwd();
			if (activeCwd) workspaceWatcher.watch(activeCwd);
			const requestId = payload && typeof payload === "object" && typeof (payload as { requestId?: unknown }).requestId === "string"
				? (payload as { requestId: string }).requestId : undefined;
			if (event.type === "session/permission") emitServerRequest("session.permission", payload, "permission", requestId);
			else if (event.type === "session/question") emitServerRequest("session.question", payload, "question", requestId);
			sendSafe(win, "app://plugin-event", event);
		});
		const winForNativeEvents = getWindow();
		const onWindowResize = () => {
			const win = getWindow();
			if (win) sendSafe(win, "app://window-resized", { maximized: win.isMaximized() });
		};
		const onWindowClosed = () => {
			for (const entry of pendingServerRequests.values()) {
				if (entry.timer) clearTimeout(entry.timer);
			}
			pendingServerRequests.clear();
			winForNativeEvents?.removeListener("resize", onWindowResize);
			winForNativeEvents?.removeListener("closed", onWindowClosed);
		};
		winForNativeEvents?.on("resize", onWindowResize);
		winForNativeEvents?.once("closed", onWindowClosed);
		const unbindRendererEmitter = bindRendererEventEmitter((channel, payload) => {
			if (channel === "pi://request-resolved" && payload && typeof payload === "object") {
				const resolvedId = (payload as { requestId?: unknown }).requestId;
				if (typeof resolvedId === "string" && resolvedId.length > 0) {
					const pending = pendingServerRequests.get(resolvedId);
					if (pending?.timer) clearTimeout(pending.timer);
					pendingServerRequests.delete(resolvedId);
				}
			}
			const win = getWindow();
			if (channel === "pi://update") {
				if (ninsorAgentStream.isAttached()) {
					ninsorAgentStream.publish(payload);
				} else if (win) {
					sendSafe(win, channel, payload);
				}
			} else {
				ninsorAgentStream.flush();
				if (win) sendSafe(win, channel, payload);
			}
		});
		const onWindowClosedCleanup = () => {
			if (typeof unsubHostEvent === "function") unsubHostEvent();
			if (typeof unsubPluginEvent === "function") unsubPluginEvent();
			unbindRendererEmitter();
			workspaceWatcher.dispose();
			ninsorAgentStream.close();
			agentHostListenersBound = false;
		};
		workspaceWatcher.watch(agentHost.getCwd());
		winForNativeEvents?.once("closed", onWindowClosedCleanup);
		})().catch((error) => {
			agentHostListenersBound = false;
			console.error("[app-ipc] agent event bridge bind failed", error);
		});
	};
	const unsubSlotActivation = slotManager.onBuiltinActivated(() => {
		bindActiveBuiltinHostListeners();
	});
	void unsubSlotActivation;
}
