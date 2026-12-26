/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import { DisposableStore, toDisposable, type IDisposable } from "@app/base";
import { AppService, type Context } from "@app/cordis";
import { defaultAgentWorkspaceDir } from "../../../platform/agent/node/host/core/hostPaths";
import {
	DEEPSEEK_REPAIR_CUSTOM_TYPE,
	type AgentHostRuntime,
	type DeepSeekRepairMarker,
	type NinsorAgentRuntime,
	type NinsorAgentSession,
	type RuntimeContext,
	type SessionFacade,
} from "./deepseekTypes";

export type DeepSeekSessionHeader = {
	version: number;
	id: string;
	createdAt: number;
	cwd?: string;
	parentSession?: string;
};

export type DeepSeekSessionEvent = {
	seq: number;
	time: number;
	type: string;
	data?: unknown;
	[key: string]: unknown;
};

function snapshotDeepSeekSessionValue(value: unknown, path = "value"): unknown {
	if (value === null || typeof value === "string" || typeof value === "boolean") return value;
	if (typeof value === "number") {
		if (!Number.isFinite(value) || Object.is(value, -0)) throw new TypeError(`${path} is not JSON-safe`);
		return value;
	}
	if (Array.isArray(value)) {
		for (let i = 0; i < value.length; i += 1) snapshotDeepSeekSessionValue(value[i], `${path}[${i}]`);
		return value;
	}
	if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) {
		throw new TypeError(`${path} is not a plain JSON value`);
	}
	for (const [key, item] of Object.entries(value)) snapshotDeepSeekSessionValue(item, `${path}.${key}`);
	return value;
}

export class DeepSeekHarnessSession {
	private readonly log: DeepSeekSessionEvent[];
	private eventsCache: readonly DeepSeekSessionEvent[] | null = null;
	private messagesCache: unknown[] | null = null;

	private constructor(
		public readonly header: DeepSeekSessionHeader,
		seed: readonly DeepSeekSessionEvent[] = [],
	) {
		this.log = seed.map((event, index) => {
			if (!event || typeof event !== "object" || event.seq !== index || typeof event.type !== "string") {
				throw new Error(`dsh-session: invalid prepared event at index ${index}`);
			}
			return Object.freeze(snapshotDeepSeekSessionValue(event, `events[${index}]`) as DeepSeekSessionEvent);
		});
	}

	static create(id: string, seed?: readonly DeepSeekSessionEvent[], header?: Partial<DeepSeekSessionHeader>): DeepSeekHarnessSession {
		return new DeepSeekHarnessSession({
			version: 0,
			id,
			createdAt: header?.createdAt ?? Date.now(),
			...(header?.cwd ? { cwd: header.cwd } : {}),
			...(header?.parentSession ? { parentSession: header.parentSession } : {}),
		}, seed);
	}

	static fromRestore(id: string, seed: readonly DeepSeekSessionEvent[], header: DeepSeekSessionHeader): DeepSeekHarnessSession {
		return new DeepSeekHarnessSession({ ...header, id }, seed);
	}

	get id(): string { return this.header.id; }
	get sessionId(): string { return this.id; }
	get cwd(): string | undefined { return this.header.cwd; }
	get events(): readonly DeepSeekSessionEvent[] {
		if (this.eventsCache) return this.eventsCache;
		const frozen = Object.freeze([...this.log]);
		this.eventsCache = frozen;
		return frozen;
	}
	get seq(): number { return this.log.length; }
	get messages(): unknown[] {
		if (this.messagesCache) return this.messagesCache;
		const derived = this.deriveMessages();
		this.messagesCache = derived;
		return derived;
	}
	get surface(): { nodes: number[]; replaceGeneration: number } {
		return { nodes: this.log.filter((event) => event.type === "user/message" || event.type === "assistant/message" || event.type === "tool/result").map((event) => event.seq), replaceGeneration: 0 };
	}

	append(type: string, data: unknown, metadata: Record<string, unknown> = {}): DeepSeekSessionEvent {
		if (!/^[a-z][a-z0-9_./-]*$/u.test(type)) throw new Error(`dsh-session: invalid event type ${JSON.stringify(type)}`);
		const event = Object.freeze({
			seq: this.log.length,
			time: Date.now(),
			type,
			...metadata,
			...(data === undefined ? {} : { data: snapshotDeepSeekSessionValue(data, `events[${this.log.length}].data`) }),
		});
		this.log.push(event);
		this.eventsCache = null;
		this.messagesCache = null;
		return event;
	}

	deriveEventMessage(event: DeepSeekSessionEvent): unknown {
		if (event.type === "user/message") return event.data ?? null;
		if (event.type === "assistant/message" || event.type === "tool/result") {
			return event.data && typeof event.data === "object" ? (event.data as { message?: unknown }).message ?? null : null;
		}
		return null;
	}

	deriveMessages(): unknown[] {
		return this.log
			.filter((event) => event.type === "user/message" || event.type === "assistant/message" || event.type === "tool/result")
			.map((event) => this.deriveEventMessage(event))
			.filter((message) => message !== null);
	}

	requestHeader(): undefined { return undefined; }
	requestContext(): undefined { return undefined; }
	prompt(): Promise<void> { return Promise.reject(new Error("dsh-session: detached session cannot prompt; use the Pi AgentSession runtime")); }
	steer(): Promise<void> { return Promise.reject(new Error("dsh-session: detached session cannot steer; use the Pi AgentSession runtime")); }
	followUp(): Promise<void> { return Promise.reject(new Error("dsh-session: detached session cannot follow up; use the Pi AgentSession runtime")); }
	abort(): Promise<void> { return Promise.resolve(); }
	subscribe(): () => void { return () => undefined; }
}

export class DeepSeekSessionPreparation implements IDisposable {
	private readonly disposables = new DisposableStore();

	private constructor(
		public readonly session: DeepSeekHarnessSession,
		public readonly revision: number = 0,
		public readonly sourceRevision?: string,
		release?: () => void,
	) {
		if (release) this.disposables.add(toDisposable(release));
	}

	static create(session: DeepSeekHarnessSession, options: { revision?: number; sourceRevision?: string; release?: () => void } = {}): DeepSeekSessionPreparation {
		return new DeepSeekSessionPreparation(session, options.revision ?? 0, options.sourceRevision, options.release);
	}

	dispose(): void { this.disposables.dispose(); }
	[Symbol.dispose](): void { this.dispose(); }
}

function ninsorAgentEntryTime(entry: Record<string, unknown>, fallback: number): number {
	if (typeof entry.timestamp === "number" && Number.isSafeInteger(entry.timestamp)) return entry.timestamp;
	if (typeof entry.timestamp === "string") {
		const parsed = Date.parse(entry.timestamp);
		if (Number.isSafeInteger(parsed) && parsed >= 0) return parsed;
	}
	return fallback;
}

function deepSeekEventType(value: unknown): string {
	return typeof value === "string" && /^[a-z][a-z0-9_./-]*$/u.test(value) ? value : "pi/custom";
}

export function projectNinsorPersistenceEntries(entries: readonly unknown[]): DeepSeekSessionEvent[] {
	const projected: DeepSeekSessionEvent[] = [];
	for (const raw of entries) {
		if (!raw || typeof raw !== "object") continue;
		const entry = raw as Record<string, unknown>;
		const index = projected.length;
		const time = ninsorAgentEntryTime(entry, Date.now());
		if (entry.type === "custom" && entry.customType === "deepseek/session-header") continue;
		if (entry.type === "custom" && entry.customType === DEEPSEEK_REPAIR_CUSTOM_TYPE) continue;
		if (entry.type === "custom" && entry.customType === "deepseek/session-event" && entry.data && typeof entry.data === "object" && !Array.isArray(entry.data)) {
			projected.push({ ...(entry.data as Record<string, unknown>), seq: index, time } as DeepSeekSessionEvent);
			continue;
		}
		if (entry.type === "custom" && entry.customType === "deepseek/agent-event" && entry.data && typeof entry.data === "object" && !Array.isArray(entry.data)) {
			const envelope = entry.data as { type?: unknown; data?: unknown };
			if (typeof envelope.type === "string") {
				projected.push({ seq: index, time, type: envelope.type, data: envelope.data ?? {} });
				continue;
			}
		}
		if (entry.type === "message" && entry.message && typeof entry.message === "object") {
			const message = snapshotDeepSeekSessionValue(entry.message, `pi.entries[${index}].message`);
			const role = (message as { role?: unknown }).role;
			if (role === "user") projected.push({ seq: index, time, type: "user/message", data: message });
			else if (role === "assistant") projected.push({ seq: index, time, type: "assistant/message", data: { turn: 0, step: index, message } });
			else if (role === "toolResult") projected.push({ seq: index, time, type: "tool/result", data: { turn: 0, step: index, message } });
			else projected.push({ seq: index, time, type: "pi/message", data: { message } });
			continue;
		}
		if (entry.type === "model_change") {
			projected.push({ seq: index, time, type: "pi/model-change", data: { provider: entry.provider, modelId: entry.modelId } });
			continue;
		}
		if (entry.type === "compaction") { projected.push({ seq: index, time, type: "pi/compaction", data: { ...entry } }); continue; }
		if (entry.type === "branch_summary") { projected.push({ seq: index, time, type: "pi/branch-summary", data: { ...entry } }); continue; }
		if (entry.type === "custom") { projected.push({ seq: index, time, type: deepSeekEventType(entry.customType), data: entry.data ?? {} }); continue; }
		projected.push({ seq: index, time, type: deepSeekEventType(entry.type), data: { ...entry } });
	}
	return projected;
}

export function pendingDeepSeekRepair(entries: readonly unknown[]): DeepSeekRepairMarker | undefined {
	const active = new Map<string, DeepSeekRepairMarker>();
	for (const raw of entries) {
		if (!raw || typeof raw !== "object") continue;
		const entry = raw as { type?: unknown; customType?: unknown; data?: unknown };
		if (entry.type !== "custom" || entry.customType !== DEEPSEEK_REPAIR_CUSTOM_TYPE || !entry.data || typeof entry.data !== "object") continue;
		const data = entry.data as Partial<DeepSeekRepairMarker>;
		if (data.version !== 1 || typeof data.repairId !== "string" || (data.operation !== "begin" && data.operation !== "commit")) continue;
		if (data.operation === "begin" && Number.isSafeInteger(data.entryCount)) active.set(data.repairId, data as DeepSeekRepairMarker);
		else if (data.operation === "commit") active.delete(data.repairId);
	}
	return [...active.values()].at(-1);
}

type DeepSeekRepairCall = { step: number; callSeq?: number };

export function interruptedNinsorTurnClosers(events: readonly DeepSeekSessionEvent[]): DeepSeekSessionEvent[] {
	let openTurn: number | null = null;
	let openStep: number | null = null;
	const pendingCalls = new Map<string, DeepSeekRepairCall>();
	for (const event of events) {
		const data = event.data && typeof event.data === "object" ? event.data as Record<string, unknown> : undefined;
		switch (event.type) {
			case "turn/start": openTurn = typeof data?.turn === "number" ? data.turn : openTurn; openStep = null; pendingCalls.clear(); break;
			case "turn/end": openTurn = null; openStep = null; pendingCalls.clear(); break;
			case "step/start": openStep = typeof data?.step === "number" ? data.step : openStep; break;
			case "step/end": openStep = null; pendingCalls.clear(); break;
			case "assistant/message": {
				const message = data?.message;
				const content = message && typeof message === "object" && Array.isArray((message as { content?: unknown }).content) ? (message as { content: unknown[] }).content : [];
				for (const block of content) {
					if (!block || typeof block !== "object") continue;
					const value = block as Record<string, unknown>;
					if (value.type !== "tool-call") continue;
					const callId = typeof value.id === "string" ? value.id : typeof value.callId === "string" ? value.callId : undefined;
					if (callId && openStep !== null) pendingCalls.set(callId, { step: openStep });
				}
				break;
			}
			case "tool/call": {
				const callId = typeof data?.callId === "string" ? data.callId : undefined;
				const pending = callId ? pendingCalls.get(callId) : undefined;
				if (pending) pending.callSeq = event.seq;
				break;
			}
			case "tool/start": {
				const callId = typeof data?.toolCallId === "string" ? data.toolCallId : typeof data?.callId === "string" ? data.callId : undefined;
				const pending = callId ? pendingCalls.get(callId) : undefined;
				if (pending) pending.callSeq = event.seq;
				break;
			}
			case "tool/result": {
				const message = data?.message;
				const source = message && typeof message === "object" ? (message as { source?: unknown }).source : undefined;
				const callId = typeof data?.callId === "string" ? data.callId : typeof data?.toolCallId === "string" ? data.toolCallId : source && typeof source === "object" && typeof (source as { callId?: unknown }).callId === "string" ? (source as { callId: string }).callId : undefined;
				if (callId) pendingCalls.delete(callId);
				break;
			}
			default: break;
		}
	}
	if (openTurn === null || events.length === 0) return [];
	const last = events[events.length - 1];
	let seq = last.seq + 1;
	const closers: DeepSeekSessionEvent[] = [];
	for (const [callId, pending] of pendingCalls) {
		const started = pending.callSeq !== undefined;
		closers.push({
			seq: seq++,
			time: last.time,
			type: "tool/result",
			data: {
				turn: openTurn,
				step: pending.step,
				message: {
					id: `interrupted-tool-result-${callId}-${seq - 1}`,
					role: "user",
					content: [{ type: "tool-result", toolCallId: callId, isError: true, content: [{ type: "text", text: started ? "The tool call was interrupted after it was recorded, but no result was durably recorded. Its outcome is unknown. Verify external state before retrying." : "The tool call was interrupted before the Harness recorded it as started. Retry it if it is still needed." }] }],
					source: { kind: "tool", callId },
				},
				error: { name: started ? "ToolOutcomeUnknownError" : "ToolNotStartedError", code: started ? "TOOL_OUTCOME_UNKNOWN" : "TOOL_NOT_STARTED" },
			},
			surfaceOp: "append",
			...(started ? { sourceEventSeqs: [pending.callSeq] } : {}),
		});
	}
	if (openStep !== null) closers.push({ seq: seq++, time: last.time, type: "step/end", data: { turn: openTurn, step: openStep } });
	closers.push({ seq: seq++, time: last.time, type: "turn/end", data: { turn: openTurn, reason: { kind: "interrupted" } } });
	return closers;
}

function sessionFacade(ninsorAgent: NinsorAgentSession): SessionFacade {
	return Object.defineProperties({
		id: ninsorAgent.sessionId,
		sessionId: ninsorAgent.sessionId,
		cwd: ninsorAgent.cwd,
		messages: ninsorAgent.messages,
	} as SessionFacade, {
		prompt: { configurable: true, value: (text: string) => ninsorAgent.prompt(text) },
		steer: { configurable: true, value: (text: string) => ninsorAgent.steer(text) },
		followUp: { configurable: true, value: (text: string) => ninsorAgent.followUp(text) },
		abort: { configurable: true, value: () => ninsorAgent.abort() },
		subscribe: { configurable: true, value: (listener: (event: unknown) => void) => ninsorAgent.subscribe(listener) },
	}) as SessionFacade;
}

export class DeepSeekSessionService extends AppService {
	static override provide = "sessions";
	private readonly context: RuntimeContext;
	private readonly harnessSessions = new Map<string, DeepSeekHarnessSession>();
	private readonly liveSessions = new Map<string, SessionFacade>();

	constructor(ctx: Context) {
		const serviceKey = ctx.get("sessions") === undefined ? "sessions" : "dshSessions";
		super(ctx, serviceKey);
		this.context = ctx as RuntimeContext;
		ctx.set("session", this);
		ctx.effect(() => () => {
			if (ctx.get("session") === this) ctx.set("session", undefined);
			this.harnessSessions.clear();
			this.liveSessions.clear();
		}, "dsh-session.singular-alias");
	}

	prepare(id?: string, options?: { seed?: readonly DeepSeekSessionEvent[]; meta?: { cwd?: string; parentSession?: string; createdAt?: number } }): DeepSeekHarnessSession {
		const sessionId = id ?? `session-${randomUUID()}`;
		if (this.harnessSessions.has(sessionId)) throw new Error(`dsh-session: session "${sessionId}" already exists`);
		return DeepSeekHarnessSession.create(sessionId, options?.seed, options?.meta);
	}

	enter(session: DeepSeekHarnessSession): () => void {
		if (this.harnessSessions.has(session.id)) throw new Error(`dsh-session: session "${session.id}" already exists`);
		this.harnessSessions.set(session.id, session);
		let active = true;
		return () => {
			if (!active) return;
			active = false;
			if (this.harnessSessions.get(session.id) === session) this.harnessSessions.delete(session.id);
		};
	}

	announce(session: DeepSeekHarnessSession): void {
		if (this.harnessSessions.get(session.id) !== session) throw new Error(`dsh-session: session "${session.id}" is not live`);
		this.ctx.emit("session/created", session);
	}

	async flush(session: DeepSeekHarnessSession): Promise<boolean> {
		if (this.harnessSessions.get(session.id) !== session) throw new Error(`dsh-session: session "${session.id}" is not live`);
		return false;
	}

	get(id?: string): SessionFacade | undefined {
		const harness = id ? this.harnessSessions.get(id) : undefined;
		if (harness) return harness;
		const live = id ? this.liveSessions.get(id) : undefined;
		if (live) return live;
		const ninsorAgent = (this.context.get("pi") as NinsorAgentRuntime | undefined)?.getSession();
		if (!ninsorAgent || (id && id !== ninsorAgent.sessionId)) return undefined;
		return sessionFacade(ninsorAgent);
	}

	async create(cwd?: string): Promise<{ sessionId?: string; sessionFile?: string; cwd: string }> {
		const host = this.context.get("agentHost") as AgentHostRuntime | undefined;
		if (!host?.newSession) throw new Error("dsh-session: session creation is unavailable");
		return host.newSession(cwd ?? defaultAgentWorkspaceDir());
	}

	async load(id: string, cwd?: string): Promise<void> {
		const host = this.context.get("agentHost") as AgentHostRuntime | undefined;
		if (!host?.loadSession) throw new Error("dsh-session: session loading is unavailable");
		await host.loadSession(id, cwd ?? defaultAgentWorkspaceDir());
	}

	async listPersisted(cwd?: string): Promise<unknown[]> {
		const host = this.context.get("agentHost") as AgentHostRuntime | undefined;
		if (host?.listSessions) return host.listSessions(cwd ?? defaultAgentWorkspaceDir());
		return this.list();
	}

	list(): SessionFacade[] {
		const current = this.get();
		const sessions = [...this.harnessSessions.values()] as SessionFacade[];
		sessions.push(...[...this.liveSessions.values()].filter((session) => !sessions.some((entry) => entry.sessionId === session.sessionId)));
		if (current && !sessions.some((session) => session.sessionId === current.sessionId)) sessions.push(current);
		return sessions;
	}

	registerLiveSession(session: SessionFacade): () => void {
		if (this.liveSessions.has(session.sessionId) || this.harnessSessions.has(session.sessionId)) {
			throw new Error(`dsh-session: session "${session.sessionId}" already exists`);
		}
		this.liveSessions.set(session.sessionId, session);
		this.ctx.emit("session/created", session);
		let active = true;
		return () => {
			if (!active) return;
			active = false;
			if (this.liveSessions.get(session.sessionId) !== session) return;
			this.liveSessions.delete(session.sessionId);
			this.ctx.emit("session/disposed", session);
		};
	}

	async history(id?: string): Promise<unknown[]> {
		const sessionId = id ?? this.get()?.sessionId;
		if (!sessionId) return [];
		return (this.context.get("eventLog") as { list?: (query?: unknown) => unknown[] } | undefined)?.list?.({ sessionId }) ?? [];
	}

	info(id?: string): unknown {
		const sessionId = id ?? this.get()?.sessionId;
		const host = this.context.get("agentHost") as AgentHostRuntime | undefined;
		return sessionId && host?.sessionInfo ? host.sessionInfo(sessionId) : null;
	}

	usage(id?: string): unknown {
		const sessionId = id ?? this.get()?.sessionId;
		const host = this.context.get("agentHost") as AgentHostRuntime | undefined;
		return sessionId && host?.sessionUsage ? host.sessionUsage(sessionId) : null;
	}

	async selectModel(modelId: string, id?: string): Promise<void> {
		const sessionId = id ?? this.get()?.sessionId;
		const host = this.context.get("agentHost") as AgentHostRuntime | undefined;
		if (!sessionId || !host?.setModel) throw new Error("dsh-session: model selection is unavailable");
		await host.setModel(modelId);
	}
}
