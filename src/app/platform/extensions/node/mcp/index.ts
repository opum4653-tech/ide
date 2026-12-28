/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Context } from "@app/cordis";
import { AppService } from "@app/cordis";
import { agentHome } from "@app/storage";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AgentToolResult, ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { CallToolResultSchema, ToolListChangedNotificationSchema, type CallToolResult, type Tool } from "@modelcontextprotocol/sdk/types.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { OAuthClientMetadata, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import type { OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import { version as PKG_VERSION } from "../../../../../../package.json";
const PKG_NAME = "@app/capabilityMcpClient";
export const MCP_SCHEMA_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const DEFAULT_MCP_IDLE_TTL_MS = 10 * 60 * 1000;

interface CachedMcpServerSchemas {
	updatedAt: number;
	tools: Tool[];
}

export interface McpServerConfig {
	transport?: string;
	command?: string;
	args?: unknown;
	env?: unknown;
	cwd?: string;
	url?: string;
	headers?: unknown;
	disabled?: boolean;
	enabled?: boolean;
	reconnect?: { enabled?: boolean; initialDelayMs?: number; maxDelayMs?: number; maxAttempts?: number };
	[key: string]: unknown;
}

export interface McpConfig {
	mcpServers?: Record<string, McpServerConfig>;
	[key: string]: unknown;
}

export interface McpCredential {
	accessToken: string;
	refreshToken?: string;
	tokenType?: string;
	expiresAt?: string;
}

export interface McpResourceHost {
	getCwd(): string | null | undefined;
	readConfig(cwd?: string | null): Promise<McpConfig>;
	readCredential(serverName: string, cwd?: string | null): Promise<McpCredential | undefined>;
	authorize?(serverName: string, signal?: AbortSignal): Promise<McpAuthorizationResult>;
	saveCredential?(serverName: string, credential: McpCredential): Promise<void>;
}

export type McpAuthorizationResult =
	| { status: "authenticated" }
	| { status: "setup_required" | "cancelled" | "failed"; error: string };

export class McpAuthorizationError extends Error {
	readonly result: Exclude<McpAuthorizationResult, { status: "authenticated" }>;

	constructor(result: Exclude<McpAuthorizationResult, { status: "authenticated" }>) {
		super(result.error);
		this.name = "McpAuthorizationError";
		this.result = result;
	}
}

export interface McpNinsorTools {
	registerTool(tool: ToolDefinition): () => void;
}

export interface McpResourceItem {
	serverName: string;
	uri: string;
	name: string;
	description?: string;
	mimeType?: string;
}

export interface McpPromptItem {
	serverName: string;
	name: string;
	description?: string;
	arguments?: Array<{ name: string; description?: string; required?: boolean }>;
}

export interface McpConnection {
	listTools(): Promise<Tool[]>;
	callTool(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<CallToolResult>;
	listResources?(): Promise<Array<{ uri: string; name: string; description?: string; mimeType?: string }>>;
	readResource?(uri: string): Promise<{ contents: Array<{ uri: string; mimeType?: string; text?: string; blob?: string }> }>;
	listPrompts?(): Promise<Array<{ name: string; description?: string; arguments?: Array<{ name: string; description?: string; required?: boolean }> }>>;
	getPrompt?(name: string, args?: Record<string, string>): Promise<{ description?: string; messages: unknown[] }>;
	setToolsChanged?(listener: () => void): void;
	setClosed?(listener: () => void): void;
	close(): Promise<void>;
}

export interface McpConnectionFactory {
	connect(serverName: string, config: McpServerConfig, credential?: McpCredential, hooks?: { saveCredential?: (credential: McpCredential) => Promise<void> }): Promise<McpConnection>;
}

export interface McpServerStatus {
	serverName: string;
	status: "connecting" | "ready" | "disabled" | "failed";
	toolCount: number;
	emailProfile?: string;
	error?: string;
}

export interface McpToolCallResult {
	serverName: string
	toolName: string
	result: CallToolResult
}

export interface McpToolCallEvent {
	phase: "start" | "end"
	callId: string
	serverName: string
	toolName: string
	ninsorAgentToolName: string
	durationMs?: number
	ok?: boolean
	error?: string
}

export type McpToolCallObserver = (event: McpToolCallEvent) => void

interface ActiveServer {
	connection: McpConnection;
	toolDisposers: Array<() => void>;
	toolNames: string[];
}

interface ServerRuntime {
	serverName: string;
	config: McpServerConfig;
	generation: number;
	active?: ActiveServer;
	connecting?: Promise<void>;
	timer?: ReturnType<typeof setTimeout>;
	attempts: number;
	connectedAt?: number;
	lastUsedAt?: number;
	disposed: boolean;
}

const RECONNECT_DEFAULTS = { enabled: true, initialDelayMs: 500, maxDelayMs: 30_000, maxAttempts: 10 } as const;

function text(value: unknown): string | undefined {
	return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function record(value: unknown): Record<string, unknown> {
	return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function stringArray(value: unknown): string[] {
	return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function stringRecord(value: unknown): Record<string, string> {
	const result: Record<string, string> = {};
	for (const [key, item] of Object.entries(record(value))) {
		if (typeof item === "string") result[key] = item;
	}
	return result;
}

function expandConfiguredEnv(value: string): string {
	return value.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (match, name: string) => process.env[name] ?? match)
}

export function buildMcpParentEnv(): Record<string, string> {
	const result: Record<string, string> = {};
	for (const [key, value] of Object.entries(process.env)) {
		if (value !== undefined && !/KEY|PASSWORD|SECRET|TOKEN|AUTH_CODE/i.test(key) && !key.toUpperCase().startsWith("DSH_")) result[key] = value;
	}
	return result;
}

function safeServerName(value: string): string {
	const normalized = value.replace(/[^A-Za-z0-9_-]/g, "_");
	return normalized.slice(0, 32) || "server";
}

import { createMcpToolDefinitions as createMcpToolDefinitionsImpl, mcpToolName as mcpToolNameImpl, type McpConnectionLike } from "./mcpTools";

export function mcpToolName(serverName: string, toolName: string): string {
  return mcpToolNameImpl(serverName, toolName);
}

export function createMcpToolDefinitions(
  serverName: string,
  tools: readonly Tool[],
  connection: Pick<McpConnection, "callTool">,
  onCall?: McpToolCallObserver,
): ToolDefinition[] {
  return createMcpToolDefinitionsImpl(serverName, tools, connection as unknown as McpConnectionLike, onCall);
}

export function buildMcpHttpHeaders(config: McpServerConfig, credential?: McpCredential): Record<string, string> {
	const headers = stringRecord(config.headers);
	if (credential?.accessToken && !Object.keys(headers).some((key) => key.toLowerCase() === "authorization")) {
		headers.Authorization = `${credential.tokenType || "Bearer"} ${credential.accessToken}`;
	}
	return headers;
}

export function buildMcpChildEnv(config: McpServerConfig, credential?: McpCredential): Record<string, string> {
	const configuredEnv = Object.fromEntries(Object.entries(stringRecord(config.env)).map(([key, value]) => [key, expandConfiguredEnv(value)]));
	const env = { ...buildMcpParentEnv(), ...configuredEnv };
	if (credential?.accessToken) {
		const tokenEnv = text(config.authEnv) || text(config.tokenEnv) || "MCP_ACCESS_TOKEN";
		if (!Object.keys(env).some((key) => key === tokenEnv)) env[tokenEnv] = credential.accessToken;
	}
	return env;
}

function credentialExpired(credential: McpCredential): boolean {
	if (!credential.expiresAt) return false;
	const expires = Date.parse(credential.expiresAt);
	if (!Number.isFinite(expires)) return false;

	return Date.now() >= expires - 60_000;
}

function oauthClientMetadata(config: McpServerConfig): OAuthClientMetadata {
	const redirectUri = text(config.redirectUri) || text(config.redirect_uri) || "http://127.0.0.1/app/oauth/callback";
	return {
		redirect_uris: [redirectUri],
		client_name: "App",
		grant_types: config.refreshToken || text(config.refresh_token) ? ["authorization_code", "refresh_token"] : ["authorization_code"],
		response_types: ["code"],
		...(text(config.scope) ? { scope: text(config.scope) } : {}),
	};
}

export function createMcpOAuthProvider(config: McpServerConfig, credential: McpCredential | undefined, saveCredential?: (credential: McpCredential) => Promise<void>): OAuthClientProvider | undefined {
	if (!credential?.accessToken && !credential?.refreshToken) return undefined;
	const clientId = text(config.clientId) || text(config.client_id);
	if (!clientId) return undefined;
	const initialExpiry = credential.expiresAt && Number.isFinite(Date.parse(credential.expiresAt))
		? Math.max(0, Math.floor((Date.parse(credential.expiresAt) - Date.now()) / 1000))
		: undefined;
	let tokens: OAuthTokens | undefined = !credential?.accessToken
		? undefined
		: {
			access_token: credential.accessToken,
			token_type: credential.tokenType || "Bearer",
			...(credential.refreshToken ? { refresh_token: credential.refreshToken } : {}),
			...(initialExpiry !== undefined ? { expires_in: initialExpiry } : {}),
		};

	let currentCredential = credential;
	let savedCodeVerifier: string | undefined;
	const metadata = oauthClientMetadata(config);
	const provider: OAuthClientProvider = {
		redirectUrl: metadata.redirect_uris[0],
		clientMetadata: metadata,
		clientInformation: () => ({ client_id: clientId, ...(text(config.clientSecret) ? { client_secret: text(config.clientSecret) } : {}) }),
		tokens: () => (credentialExpired(currentCredential) ? undefined : tokens),
		saveTokens: async (next) => {
			const expiresAt = typeof next.expires_in === "number" ? new Date(Date.now() + next.expires_in * 1000).toISOString() : undefined;
			tokens = { ...next, ...(expiresAt ? { expires_in: Math.max(0, Math.floor((Date.parse(expiresAt) - Date.now()) / 1000)) } : {}) };
			currentCredential = {
				...currentCredential,
				accessToken: next.access_token,
				...(next.refresh_token ? { refreshToken: next.refresh_token } : {}),
				...(next.token_type ? { tokenType: next.token_type } : {}),
				...(expiresAt ? { expiresAt } : {}),
			};
			if (saveCredential) await saveCredential({
				accessToken: next.access_token,
				refreshToken: next.refresh_token,
				tokenType: next.token_type,
				expiresAt,
			});
		},
		redirectToAuthorization: async () => undefined,
		saveCodeVerifier: (verifier) => {

			savedCodeVerifier = verifier;
		},
		codeVerifier: () => {
			if (!savedCodeVerifier) throw new Error("MCP OAuth code verifier is missing; restart authorization");
			return savedCodeVerifier;
		},
	};
	return provider;
}

function buildHttpClient(serverName: string): Client {
	return new Client({ name: `${PKG_NAME}:${serverName}`, version: PKG_VERSION }, { capabilities: {} });
}

export const defaultMcpConnectionFactory: McpConnectionFactory = {
	async connect(serverName, config, credential, hooks) {
		let transport: Transport;
		let client = buildHttpClient(serverName);
		const url = text(config.url);
		if (url) {
			const headers = buildMcpHttpHeaders(config, credential);
			const authProvider = createMcpOAuthProvider(config, credential, hooks?.saveCredential);
			const preferSse = config.transport === "sse" || /\/sse(?:$|[?#])/i.test(url);
			if (preferSse) {
				transport = new SSEClientTransport(new URL(url), { requestInit: { headers }, authProvider });
			} else {
				transport = new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers }, authProvider });
			}
		} else {
			const command = text(config.command);
			if (!command) throw new Error(`MCP server ${serverName} has neither url nor command`);
			if (credential && credentialExpired(credential)) {
				throw Object.assign(new Error(`MCP server ${serverName}: stored OAuth access token is expired; re-authorization is required`), { code: "awaiting_authorization" });
			}
			transport = new StdioClientTransport({
				command,
				args: stringArray(config.args),
				env: buildMcpChildEnv(config, credential),
				cwd: text(config.cwd),
			});
		}
		let closedListener: (() => void) | undefined;
		transport.onclose = () => closedListener?.();
		try {
			await client.connect(transport);
		} catch (primaryErr) {
			if (url && config.transport !== "sse") {
				try {
					await transport.close().catch(() => undefined);
					const headers = buildMcpHttpHeaders(config, credential);
					const authProvider = createMcpOAuthProvider(config, credential, hooks?.saveCredential);
					const sseTransport = new SSEClientTransport(new URL(url), { requestInit: { headers }, authProvider });
					sseTransport.onclose = () => closedListener?.();
					client = buildHttpClient(serverName);
					await client.connect(sseTransport);
					transport = sseTransport;
				} catch {
					throw primaryErr;
				}
			} else {
				throw primaryErr;
			}
		}
		return {
			listTools: async () => (await client.listTools()).tools,
			callTool: async (name, args, signal) => await client.callTool({ name, arguments: args }, CallToolResultSchema, { signal }) as CallToolResult,
			listResources: async () => {
				try {
					return (await client.listResources()).resources ?? [];
				} catch {
					return [];
				}
			},
			readResource: async (uri) => await client.readResource({ uri }),
			listPrompts: async () => {
				try {
					return (await client.listPrompts()).prompts ?? [];
				} catch {
					return [];
				}
			},
			getPrompt: async (name, args) => await client.getPrompt({ name, arguments: args }),
			setToolsChanged: (listener) => client.setNotificationHandler(ToolListChangedNotificationSchema, listener),
			setClosed: (listener) => { closedListener = listener; },
			close: () => client.close(),
		};
	},
};

export class McpClient extends AppService {
	static provide = "mcpClient" as const;

	private readonly host: McpResourceHost;
	private readonly ninsorAgent: McpNinsorTools;
	private readonly factory: McpConnectionFactory;
	private readonly authorization?: { registerFlow(flow: { key: string; label: string; methods: readonly [{ id: string; label: string }, ...{ id: string; label: string }[]]; run(session: { signal: AbortSignal }): Promise<void> }): () => void; begin(request: { key: string; signal?: AbortSignal; interaction: { notify: () => void; prompt: () => Promise<string> } }): Promise<{ status: "authorized" | "cancelled" }> };
	private readonly active = new Map<string, ActiveServer>();
	private readonly runtimes = new Map<string, ServerRuntime>();
	private readonly statuses = new Map<string, McpServerStatus>();
	private reloadPromise: Promise<void> = Promise.resolve();
	private readonly authorizationDisposers = new Map<string, () => void>();
	private readonly builtinDisposers: Array<() => void> = [];
	private callSequence = 0;
	private readonly cachedSchemas = new Map<string, CachedMcpServerSchemas>();

	private schemaCachePath(): string {
		return join(agentHome(), "mcp-schema-cache.json");
	}

	private loadSchemaCache(): void {
		if (this.cachedSchemas.size > 0) return;
		try {
			const file = this.schemaCachePath();
			if (!existsSync(file)) return;
			const parsed = JSON.parse(readFileSync(file, "utf8")) as Record<string, CachedMcpServerSchemas>;
			const cutoff = Date.now() - MCP_SCHEMA_CACHE_TTL_MS;
			for (const [k, v] of Object.entries(parsed)) {
				if (v && Array.isArray(v.tools) && typeof v.updatedAt === "number" && v.updatedAt >= cutoff) {
					this.cachedSchemas.set(k, v);
				}
			}
		} catch {
			// Ignore corrupt cache cleanly
		}
	}

	private persistSchemaCache(): void {
		try {
			const file = this.schemaCachePath();
			mkdirSync(agentHome(), { recursive: true });
			const out: Record<string, CachedMcpServerSchemas> = {};
			const cutoff = Date.now() - MCP_SCHEMA_CACHE_TTL_MS;
			for (const [k, v] of this.cachedSchemas) {
				if (v.updatedAt >= cutoff) out[k] = v;
			}
			writeFileSync(file, JSON.stringify(out), "utf8");
		} catch {
			// Best-effort schema cache persistence
		}
	}

	getCachedToolSchemas(serverName: string): Tool[] {
		this.loadSchemaCache();
		const entry = this.cachedSchemas.get(serverName);
		if (!entry) return [];
		if (Date.now() - entry.updatedAt > MCP_SCHEMA_CACHE_TTL_MS) {
			this.cachedSchemas.delete(serverName);
			return [];
		}
		return entry.tools;
	}

	async disposeIdleServers(idleTtlMs = DEFAULT_MCP_IDLE_TTL_MS): Promise<number> {
		const now = Date.now();
		let disposed = 0;
		for (const [serverName, runtime] of this.runtimes) {
			if (!runtime.active) continue;
			const lastTouch = runtime.lastUsedAt ?? runtime.connectedAt ?? now;
			if (now - lastTouch < idleTtlMs) continue;
			const active = runtime.active;
			runtime.active = undefined;
			this.active.delete(serverName);
			for (const dispose of active.toolDisposers.splice(0)) dispose();
			await active.connection.close().catch(() => undefined);
			this.statuses.set(serverName, { serverName, status: "disabled", toolCount: this.getCachedToolSchemas(serverName).length });
			disposed += 1;
		}
		return disposed;
	}

	constructor(ctx: Context, host: McpResourceHost, ninsorAgent: McpNinsorTools, factory = defaultMcpConnectionFactory) {
		super(ctx, "mcpClient");
		this.host = host;
		this.ninsorAgent = ninsorAgent;
		this.factory = factory;
		this.authorization = ctx.get("authorization") as typeof this.authorization;
		this.registerResourceAndPromptTools();
	}

	private registerResourceAndPromptTools(): void {
		const register = this.ninsorAgent.registerTool.bind(this.ninsorAgent);
		this.builtinDisposers.push(
			register({
				name: "mcpListResources",
				label: "List MCP resources",
				description: "List resources exposed by all connected MCP servers.",
				parameters: { type: "object", properties: {} } as unknown as ToolDefinition["parameters"],
				execute: async () => {
					const items = await this.listAllResources();
					return {
						content: [{ type: "text", text: items.length ? JSON.stringify(items, null, 2) : "No MCP resources exposed." }],
						details: { ok: true, count: items.length, resources: items },
					};
				},
			}),
			register({
				name: "mcpReadResource",
				label: "Read MCP resource",
				description: "Read a resource URI from a connected MCP server.",
				parameters: {
					type: "object",
					properties: {
						serverName: { type: "string", description: "Connected MCP server name" },
						uri: { type: "string", description: "Resource URI to read" },
					},
					required: ["serverName", "uri"],
				} as unknown as ToolDefinition["parameters"],
				execute: async (_id, args) => {
					const serverName = String((args as Record<string, unknown>)?.serverName ?? "");
					const uri = String((args as Record<string, unknown>)?.uri ?? "");
					const res = await this.readResource(serverName, uri);
					const textOut = res.contents.map((c) => c.text ?? `[binary ${c.mimeType ?? "application/octet-stream"}: ${c.uri}]`).join("\n\n");
					return {
						content: [{ type: "text", text: textOut || JSON.stringify(res) }],
						details: { ok: true, serverName, uri, contents: res.contents },
					};
				},
			}),
			register({
				name: "mcpListPrompts",
				label: "List MCP prompts",
				description: "List reusable prompt templates exposed by connected MCP servers.",
				parameters: { type: "object", properties: {} } as unknown as ToolDefinition["parameters"],
				execute: async () => {
					const items = await this.listAllPrompts();
					return {
						content: [{ type: "text", text: items.length ? JSON.stringify(items, null, 2) : "No MCP prompts exposed." }],
						details: { ok: true, count: items.length, prompts: items },
					};
				},
			}),
			register({
				name: "mcpGetPrompt",
				label: "Get MCP prompt",
				description: "Resolve a prompt template from a connected MCP server with optional string arguments.",
				parameters: {
					type: "object",
					properties: {
						serverName: { type: "string", description: "Connected MCP server name" },
						name: { type: "string", description: "Prompt template name" },
						arguments: { type: "object", description: "Optional key/value string arguments" },
					},
					required: ["serverName", "name"],
				} as unknown as ToolDefinition["parameters"],
				execute: async (_id, args) => {
					const rec = (args as Record<string, unknown>) ?? {};
					const serverName = String(rec.serverName ?? "");
					const promptName = String(rec.name ?? "");
					const rawArgs = rec.arguments && typeof rec.arguments === "object" ? stringRecord(rec.arguments) : undefined;
					const res = await this.getPrompt(serverName, promptName, rawArgs);
					return {
						content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
						details: { ok: true, serverName, name: promptName, result: res },
					};
				},
			}),
		);
	}

	list(): McpServerStatus[] {
		return [...this.statuses.values()].map((status) => ({ ...status }));
	}

	listToolNames(serverName: string): string[] {
		const active = this.active.get(serverName);
		if (!active) return [];
		const prefix = `mcp__${safeServerName(serverName)}__`;
		return active.toolNames.map((name) => name.startsWith(prefix) ? name.slice(prefix.length) : name);
	}

	async listAllResources(): Promise<McpResourceItem[]> {
		const out: McpResourceItem[] = [];
		for (const [serverName, active] of this.active.entries()) {
			if (!active.connection.listResources) continue;
			try {
				const items = await active.connection.listResources();
				for (const item of items) {
					out.push({ serverName, uri: item.uri, name: item.name, description: item.description, mimeType: item.mimeType });
				}
			} catch {
				// Ignore servers that do not expose resources
			}
		}
		return out;
	}

	async readResource(serverName: string, uri: string) {
		const active = this.active.get(serverName);
		if (!active?.connection.readResource) throw new Error(`MCP server '${serverName}' does not support resources.`);
		return active.connection.readResource(uri);
	}

	async listAllPrompts(): Promise<McpPromptItem[]> {
		const out: McpPromptItem[] = [];
		for (const [serverName, active] of this.active.entries()) {
			if (!active.connection.listPrompts) continue;
			try {
				const items = await active.connection.listPrompts();
				for (const item of items) {
					out.push({ serverName, name: item.name, description: item.description, arguments: item.arguments });
				}
			} catch {
				// Ignore servers that do not expose prompts
			}
		}
		return out;
	}

	async getPrompt(serverName: string, name: string, args?: Record<string, string>) {
		const active = this.active.get(serverName);
		if (!active?.connection.getPrompt) throw new Error(`MCP server '${serverName}' does not support prompts.`);
		return active.connection.getPrompt(name, args);
	}

	async callTool(serverName: string, toolName: string, args: Record<string, unknown>): Promise<McpToolCallResult> {
		let active = this.active.get(serverName);
		if (!active) {
			const rt = this.runtimes.get(serverName);
			if (rt && !rt.disposed && rt.config.disabled !== true && rt.config.enabled !== false) {
				await this.startRuntime(rt);
				active = this.active.get(serverName);
			}
		}
		if (!active) throw new Error(`MCP server is not connected: ${serverName}`);
		const runtime = this.runtimes.get(serverName);
		if (runtime) runtime.lastUsedAt = Date.now();
		const ninsorAgentToolName = mcpToolName(serverName, toolName);
		const callId = `mcp-${Date.now().toString(36)}-${++this.callSequence}`;
		const startedAt = Date.now();
		this.emitToolEvent({ phase: "start", callId, serverName, toolName, ninsorAgentToolName });
		try {
			const result = await active.connection.callTool(toolName, args);
			this.emitToolEvent({ phase: "end", callId, serverName, toolName, ninsorAgentToolName, durationMs: Date.now() - startedAt, ok: true });
			return { serverName, toolName, result };
		} catch (error) {
			this.emitToolEvent({ phase: "end", callId, serverName, toolName, ninsorAgentToolName, durationMs: Date.now() - startedAt, ok: false, error: error instanceof Error ? error.message : String(error) });
			throw error;
		}
	}

	private emitToolEvent(event: McpToolCallEvent): void {
		this.ctx.emit(`mcp/tool-${event.phase}`, event);
	}

	reload(): Promise<void> {
		this.reloadPromise = this.reloadPromise.catch(() => undefined).then(() => this.reloadNow());
		return this.reloadPromise;
	}

	private async reloadNow(): Promise<void> {
		await this.disposeConnections();
		for (const dispose of this.authorizationDisposers.values()) dispose();
		this.authorizationDisposers.clear();
		const config = await this.host.readConfig(this.host.getCwd());
		this.statuses.clear();
		for (const [serverName, server] of Object.entries(config.mcpServers ?? {})) {
			this.registerAuthorizationFlow(serverName);
			if (server.disabled === true || server.enabled === false) {
				this.statuses.set(serverName, { serverName, status: "disabled", toolCount: 0 });
				continue;
			}
			await this.connectServer(serverName, server);
		}
	}

	private registerAuthorizationFlow(serverName: string): void {
		if (!this.authorization || !this.host.authorize || this.authorizationDisposers.has(serverName)) return;
		const dispose = this.authorization.registerFlow({
			key: `mcp/${serverName}`,
			label: `MCP: ${serverName}`,
			methods: [{ id: "oauth", label: "OAuth" }],
			run: async ({ signal }) => {
				const result = await this.host.authorize!(serverName, signal);
				if (result.status !== "authenticated") throw new McpAuthorizationError(result);
			},
		});
		this.authorizationDisposers.set(serverName, dispose);
	}

	async authorize(serverName: string, signal?: AbortSignal): Promise<McpAuthorizationResult> {
		if (!this.authorization || !this.host.authorize) return { status: "failed", error: "MCP authorization service is unavailable" };
		if (!this.authorizationDisposers.has(serverName)) {
			const config = await this.host.readConfig(this.host.getCwd());
			if (!config.mcpServers?.[serverName]) return { status: "failed", error: `MCP server not found: ${serverName}` };
			this.registerAuthorizationFlow(serverName);
		}
		try {
			const result = await this.authorization.begin({
				key: `mcp/${serverName}`,
				signal,
				interaction: { notify: () => undefined, prompt: async () => "" },
			});
			return result.status === "authorized" ? { status: "authenticated" } : { status: "cancelled", error: "OAuth authorization cancelled" };
		} catch (error) {
			if (error instanceof McpAuthorizationError) return error.result;
			return { status: "failed", error: error instanceof Error ? error.message : String(error) };
		}
	}

	private async connectServer(serverName: string, config: McpServerConfig): Promise<void> {
		const runtime: ServerRuntime = { serverName, config, generation: 0, attempts: 0, disposed: false };
		this.runtimes.set(serverName, runtime);
		await this.startRuntime(runtime);
	}

	private reconnectPolicy(runtime: ServerRuntime) {
		const config = runtime.config.reconnect;
		return {
			enabled: config?.enabled ?? RECONNECT_DEFAULTS.enabled,
			initialDelayMs: Math.max(1, config?.initialDelayMs ?? RECONNECT_DEFAULTS.initialDelayMs),
			maxDelayMs: Math.max(1, config?.maxDelayMs ?? RECONNECT_DEFAULTS.maxDelayMs),
			maxAttempts: Math.max(1, Math.floor(config?.maxAttempts ?? RECONNECT_DEFAULTS.maxAttempts)),
		};
	}

	private async startRuntime(runtime: ServerRuntime): Promise<void> {
		if (runtime.disposed || runtime.connecting) return runtime.connecting;
		runtime.generation += 1;
		const generation = runtime.generation;
		this.statuses.set(runtime.serverName, { serverName: runtime.serverName, status: "connecting", toolCount: runtime.active?.toolNames.length ?? 0 });
		const connecting = this.connectRuntime(runtime, generation);
		runtime.connecting = connecting;
		try { await connecting; } finally {
			if (runtime.connecting === connecting) runtime.connecting = undefined;
			if (!runtime.disposed && generation === runtime.generation && !runtime.active && !runtime.timer) this.scheduleReconnect(runtime);
		}
	}

	private async connectRuntime(runtime: ServerRuntime, generation: number): Promise<void> {
		let connection: McpConnection | undefined;
		try {
			const credential = await this.host.readCredential(runtime.serverName, this.host.getCwd());
			const saveCredential = this.host.saveCredential ? {
				saveCredential: (next: McpCredential) => this.host.saveCredential!(runtime.serverName, next),
			} : undefined;
			connection = saveCredential
				? await this.factory.connect(runtime.serverName, runtime.config, credential, saveCredential)
				: await this.factory.connect(runtime.serverName, runtime.config, credential);
			if (runtime.disposed || generation !== runtime.generation) {
				await connection.close();
				return;
			}
			const active: ActiveServer = { connection, toolDisposers: [], toolNames: [] };
			runtime.active = active;
			this.active.set(runtime.serverName, active);
			connection.setToolsChanged?.(() => {
				void this.refreshTools(runtime.serverName).catch((error) => this.connectionFailed(runtime, generation, error));
			});
			connection.setClosed?.(() => this.connectionClosed(runtime, generation, active));
			await this.refreshTools(runtime.serverName);
			if (runtime.active !== active) return;
			runtime.connectedAt = Date.now();
		} catch (error) {
			if (connection) {
				try { await connection.close(); } catch {   }
			}
			if (!runtime.disposed && generation === runtime.generation) this.connectionFailed(runtime, generation, error);
		}
	}

	private connectionClosed(runtime: ServerRuntime, generation: number, active: ActiveServer): void {
		if (runtime.disposed || generation !== runtime.generation || runtime.active !== active) return;
		runtime.active = undefined;
		this.active.delete(runtime.serverName);
		for (const dispose of active.toolDisposers.splice(0)) dispose();
		void active.connection.close().catch((error) => this.ctx.emit("mcp/close-failed", { serverName: runtime.serverName, error: String(error) }));
		this.statuses.set(runtime.serverName, { serverName: runtime.serverName, status: "failed", toolCount: 0, error: "MCP connection closed" });
		this.scheduleReconnect(runtime);
	}

	private connectionFailed(runtime: ServerRuntime, generation: number, error: unknown): void {
		if (runtime.disposed || generation !== runtime.generation) return;
		const active = runtime.active;
		if (active) {
			runtime.active = undefined;
			this.active.delete(runtime.serverName);
			for (const dispose of active.toolDisposers.splice(0)) dispose();
			void active.connection.close().catch((closeError) => this.ctx.emit("mcp/close-failed", { serverName: runtime.serverName, error: String(closeError) }));
		}
		this.statuses.set(runtime.serverName, { serverName: runtime.serverName, status: "failed", toolCount: 0, error: String(error) });
		this.ctx.emit("mcp/failed", { serverName: runtime.serverName, error: String(error) });
		this.scheduleReconnect(runtime);
	}

	private scheduleReconnect(runtime: ServerRuntime): void {
		if (runtime.disposed || runtime.timer || runtime.connecting) return;
		const policy = this.reconnectPolicy(runtime);
		if (!policy.enabled || runtime.attempts >= policy.maxAttempts) return;
		if (runtime.connectedAt && Date.now() - runtime.connectedAt >= policy.maxDelayMs) runtime.attempts = 0;
		runtime.attempts += 1;
		const delay = Math.min(policy.maxDelayMs, policy.initialDelayMs * 2 ** (runtime.attempts - 1));
		runtime.timer = setTimeout(() => {
			runtime.timer = undefined;
			void this.startRuntime(runtime);
		}, delay);
		runtime.timer.unref?.();
	}

	private async refreshTools(serverName: string): Promise<void> {
		const active = this.active.get(serverName);
		if (!active) return;
		const runtime = this.runtimes.get(serverName);
		const tools = await active.connection.listTools();
		if (this.active.get(serverName) !== active) return;
		this.cachedSchemas.set(serverName, { updatedAt: Date.now(), tools: [...tools] });
		this.persistSchemaCache();
		const definitions = createMcpToolDefinitions(serverName, tools, active.connection, (event) => this.emitToolEvent(event));
		for (const dispose of active.toolDisposers.splice(0)) dispose();
		active.toolNames = definitions.map((tool) => tool.name);
		active.toolDisposers = definitions.map((tool) => this.ninsorAgent.registerTool(tool));
		this.statuses.set(serverName, { serverName, status: "ready", toolCount: definitions.length, ...(typeof runtime?.config.emailProfile === "string" && runtime.config.emailProfile.trim() ? { emailProfile: runtime.config.emailProfile.trim() } : {}) });
		this.ctx.emit("mcp/ready", { serverName, toolCount: definitions.length });
	}

	private async disposeConnections(): Promise<void> {
		const runtimes = [...this.runtimes.values()];
		for (const runtime of runtimes) {
			runtime.disposed = true;
			runtime.generation += 1;
			if (runtime.timer) clearTimeout(runtime.timer);
			runtime.timer = undefined;
		}
		await Promise.all(runtimes.map((runtime) => runtime.connecting));
		const entries = [...this.active.entries()];
		this.active.clear();
		this.runtimes.clear();
		for (const [serverName, active] of entries) {
			for (const dispose of active.toolDisposers.splice(0)) dispose();
			try { await active.connection.close(); } catch (error) { this.ctx.emit("mcp/close-failed", { serverName, error: String(error) }); }
		}
	}

	async disposeConnectionsAndStop(): Promise<void> {
		await this.reloadPromise;
		await this.disposeConnections();
		for (const dispose of this.authorizationDisposers.values()) dispose();
		this.authorizationDisposers.clear();
		for (const dispose of this.builtinDisposers.splice(0)) dispose();
	}
}

declare module "@app/cordis" {
	interface Context {
		mcpClient: McpClient
	}
}

export function mountMcpClient(ctx: Context): () => void {
	const host = ctx.get("mcpResources") as McpResourceHost | undefined;
	const ninsorAgent = (ctx.get("pi") as { tools?: McpNinsorTools } | undefined)?.tools;
	if (!host || !ninsorAgent || !ctx.get("authorization")) throw new Error("app-mcp-client requires mcpResources, authorization, and pi services");
	const service = new McpClient(ctx, host, ninsorAgent);
	void service.reload().catch((error) => ctx.emit("mcp/failed", { error: String(error) }));
	ctx.effect(() => () => { void service.disposeConnectionsAndStop(); });
	return () => { void service.disposeConnectionsAndStop(); };
}
