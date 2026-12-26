/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFile, mkdir, writeFile, rename, rm, stat } from "node:fs/promises";
import { join, basename } from "node:path";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";

import { HarnessCursorStore } from "@app/storage";

import { ninsorAgentHome as _piHome, isPathWithin as _isPathWithin } from "./hostPaths";
import { type AgentHostState } from "./stateShape";
import { createDefaultAgentHostState } from "./defaultState";

let state: AgentHostState = createDefaultAgentHostState();
let ninsorAgentHome: () => string = _piHome;
let isPathWithin: (root: string, candidate: string) => boolean = () => false;
let cursorCache: Record<string, number> | null = null;
let legacyCursorMigrated = false;

export function installHarnessCursors(deps: {
  state: AgentHostState;
  ninsorAgentHome: () => string;
  isPathWithin: (root: string, candidate: string) => boolean;
}): void {
  if (deps.state) state = deps.state;
  if (deps.ninsorAgentHome) ninsorAgentHome = deps.ninsorAgentHome;
  if (deps.isPathWithin) isPathWithin = deps.isPathWithin;
  cursorCache = null;
  legacyCursorMigrated = false;
}
import { listProfilePackages } from "@app/pluginHost";
import { hookConfigSummary } from "../../../../../code/electronMain/host/core/agentHooks";

function harnessCursorPath(): string {
	return join(ninsorAgentHome(), "app-harness-cursors.json");
}

function getHarnessCursorStore(): HarnessCursorStore {
	state.harnessCursorStore ??= new HarnessCursorStore(join(ninsorAgentHome(), "app.sqlite"));
	return state.harnessCursorStore;
}

function harnessResumeTokenPath(): string {
	return join(ninsorAgentHome(), "app-harness-resume-token");
}

async function getHarnessResumeToken(): Promise<string | undefined> {
	try {
		return (await readFile(harnessResumeTokenPath(), "utf8")).trim() || undefined;
	} catch {
		return undefined;
	}
}

let harnessResumeTokenWrite: Promise<void> = Promise.resolve();
let harnessCursorWrite: Promise<void> = Promise.resolve();

async function setHarnessResumeToken(token: unknown): Promise<string | undefined> {
	if (typeof token !== "string") {
		throw Object.assign(new Error("harness resume token must be a string"), { code: "bad-request" });
	}
	if (token.length < 16 || token.length > 4096) {
		throw Object.assign(
			new Error(`harness resume token length must be between 16 and 4096 characters (received ${token.length})`),
			{ code: "bad-request" },
		);
	}
	const path = harnessResumeTokenPath();
	const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
	harnessResumeTokenWrite = harnessResumeTokenWrite
		.catch(() => undefined)
		.then(async () => {
			await mkdir(ninsorAgentHome(), { recursive: true });
			try {
				await writeFile(temporary, `${token}\n`, { encoding: "utf8", mode: 0o600 });
				await rename(temporary, path);
			} finally {
				await rm(temporary, { force: true }).catch(() => undefined);
			}
		});
	await harnessResumeTokenWrite;
	return token;
}

async function readHarnessSessionCursors(): Promise<Record<string, number>> {
	if (cursorCache) return { ...cursorCache };
	const path = harnessCursorPath();
	let legacyNormalized: Record<string, number> | undefined;
	if (!legacyCursorMigrated) {
		try {
			const raw = JSON.parse(await readFile(path, "utf8")) as { cursors?: unknown };
			const cursors = raw && typeof raw === "object" ? (raw as { cursors?: unknown }).cursors : undefined;
			if (cursors && typeof cursors === "object") {
				const normalized: Record<string, number> = {};
				for (const [sessionId, value] of Object.entries(cursors as Record<string, unknown>)) {
					if (typeof sessionId === "string" && Number.isSafeInteger(value) && Number(value) >= -1) {
						normalized[sessionId] = Number(value);
					}
				}
				legacyNormalized = normalized;
			}
		} catch {
			// Legacy file absent or unreadable
		}
		legacyCursorMigrated = true;
	}
	const persisted = await getHarnessCursorStore().read().catch(() => ({}));
	if (Object.keys(persisted).length === 0 && legacyNormalized && Object.keys(legacyNormalized).length > 0) {
		await getHarnessCursorStore().upsert(legacyNormalized).catch(() => undefined);
		await rm(path, { force: true }).catch(() => undefined);
		cursorCache = { ...legacyNormalized };
		return { ...cursorCache };
	}
	if (legacyNormalized && (await stat(path).catch(() => null))) {
		await rm(path, { force: true }).catch(() => undefined);
	}
	cursorCache = { ...persisted };
	return { ...cursorCache };
}

async function writeHarnessSessionCursors(cursors: Record<string, unknown>): Promise<Record<string, number>> {
	harnessCursorWrite = harnessCursorWrite
		.catch(() => undefined)
		.then(async () => {
			const existing = await readHarnessSessionCursors();
			const changed: Record<string, number> = {};
			for (const [sessionId, value] of Object.entries(cursors)) {
				if (typeof sessionId === "string" && Number.isSafeInteger(value) && Number(value) >= -1) {
					const numeric = Number(value);
					if ((existing[sessionId] ?? -2) < numeric) {
						existing[sessionId] = numeric;
						changed[sessionId] = numeric;
					}
				}
			}
			cursorCache = existing;
			if (Object.keys(changed).length > 0) {
				await getHarnessCursorStore().upsert(changed);
			}
		});
	await harnessCursorWrite;
	return { ...(cursorCache ?? {}) };
}

async function getHarnessSessionCursors(): Promise<Record<string, number>> {
	return readHarnessSessionCursors();
}

async function setHarnessSessionCursors(cursors: unknown): Promise<Record<string, number>> {
	if (!cursors || typeof cursors !== "object" || Array.isArray(cursors)) {
		throw Object.assign(new Error("harness session cursors must be an object"), { code: "bad-request" });
	}
	return writeHarnessSessionCursors(cursors as Record<string, unknown>);
}

function listCommands() {

	const adapterCommandNames = new Set<string>();
	for (const status of state.ninsorAgentExtensionStatuses) {
		if (status.mode !== "adapter") continue;
		for (const name of status.commands ?? []) adapterCommandNames.add(name);
	}
	const commands = state.session?.extensionRunner?.getRegisteredCommands?.() ?? [];
	return commands.map((command) => {
		const rawName = command?.invocationName || command?.name || "";
		const name = typeof rawName === "string" ? rawName : String(rawName);
		const rawDescription = command?.description;
		const rawSource = command?.sourceInfo?.source;
		return {
			name,
			...(typeof rawDescription === "string" ? { description: rawDescription } : {}),
			source: typeof rawSource === "string" ? rawSource : "extension",
			isAdapter: adapterCommandNames.has(name),
		};
	});
}

async function listSkills(requestedCwd?: string | null) {

	const { listSkills } = await import("../../../../../code/electronMain/host/ninsorAgentResources/skills");
	const localSkills = await listSkills(requestedCwd ?? state.cwd);
	const loadedSkills = state.ninsorAgentResourceLoader?.getSkills().skills ?? [];
	const merged = new Map(localSkills.map((skill) => [skill.name, skill]));
	for (const skill of loadedSkills) {
		if (merged.has(skill.name)) continue;
		try {
			await stat(skill.filePath);
		} catch {
			continue;
		}
		const sourceInfo = skill.sourceInfo;
		merged.set(skill.name, {
			name: skill.name,
			displayName: skill.name,
			description: skill.description,
			scope: sourceInfo?.scope === "project" ? "project" : "user",
			enabled: true,
			userInvocable: true,
			path: skill.filePath,
		});
	}
	return [...merged.values()].sort((left, right) => left.name.localeCompare(right.name));
}

async function resourceInventory() {
	const loader = state.ninsorAgentResourceLoader;
	const skills = loader?.getSkills() ?? { skills: [], diagnostics: [] };
	const prompts = loader?.getPrompts() ?? { prompts: [], diagnostics: [] };
	const themes = loader?.getThemes() ?? { themes: [], diagnostics: [] };
	const agents = loader?.getAgentsFiles() ?? { agentsFiles: [] };
	const extensionResult = loader?.getExtensions() ?? { extensions: [], errors: [] };
	const extensionStatuses = state.ninsorAgentExtensionStatuses;
	const profilePackages = state.profileOptions ? await listProfilePackages(state.profileOptions) : [];
	const packageNameForPath = (path: string | undefined): string | undefined => {
		if (!path) return undefined;
		return profilePackages.find((pkg) => isPathWithin(pkg.path, path))?.name;
	};
	const extensions = extensionResult.extensions.map((extension) => {
		const source = extension.resolvedPath ?? extension.path;
		const status = extensionStatuses.find((entry) => entry.source === source || entry.id === source);
		const commands = [...extension.commands.keys()];
		const tools = [...extension.tools.keys()];
		return {
			id: status?.id ?? source,
			name: status?.name ?? basename(extension.path),
			path: extension.path,
			resolvedPath: extension.resolvedPath,
			state: status?.state ?? "loaded",
			source: status?.source ?? source,
			builtIn: status?.builtIn ?? false,
			managed: status?.managed ?? false,
			sourceScope: status?.sourceScope,
			sourceOrigin: status?.sourceOrigin,
			sourceBaseDir: status?.sourceBaseDir,
			packageName: status?.packageName ?? packageNameForPath(status?.sourceBaseDir ?? extension.path),
			version: status?.version,
			diagnostics: status?.diagnostics,
			disabledReason: status?.disabledReason,
			mode: status?.mode,
			adapter: status?.adapter,
			commands,
			tools,
			commandCount: commands.length,
			toolCount: tools.length,
			health: status?.health ?? "healthy",
			error: status?.error,
		};
	});
	const extensionIds = new Set(extensions.map((extension) => extension.id));
	for (const status of extensionStatuses) {
		if (extensionIds.has(status.id)) continue;
		extensions.push({
			id: status.id,
			name: status.name,
			path: status.source ?? status.id,
			resolvedPath: status.source ?? status.id,
			state: status.state,
			source: status.source ?? status.id,
			builtIn: status.builtIn ?? false,
			managed: status.managed ?? false,
			sourceScope: status.sourceScope,
			sourceOrigin: status.sourceOrigin,
			sourceBaseDir: status.sourceBaseDir,
			packageName: status.packageName ?? packageNameForPath(status.sourceBaseDir ?? status.source),
			version: status.version,
			diagnostics: status.diagnostics,
			disabledReason: status.disabledReason,
			mode: status.mode,
			adapter: status.adapter,
			commands: [...(status.commands ?? [])],
			tools: [],
			commandCount: status.commands?.length ?? 0,
			toolCount: status.toolCount ?? 0,
			health: status.health ?? (status.state === "failed" ? "failed" : status.state === "disabled" ? "degraded" : "healthy"),
			error: status.error,
		});
	}
	const extensionDiagnostics: Array<{ type: "error"; path: string | undefined; message: string }> = extensionResult.errors.map((error) => ({
		type: "error" as const,
		path: error.path,
		message: error.error,
	}));
	return {
		agents: agents.agentsFiles.map((agent) => ({ name: basename(agent.path, ".md"), path: agent.path })),
		extensions,
		hooks: hookConfigSummary(state.hookConfigs),
		skills: skills.skills.map((skill) => ({ name: skill.name, path: skill.filePath })),
		prompts: prompts.prompts.map((prompt) => ({ name: prompt.name, path: prompt.filePath })),
		themes: themes.themes.map((theme) => ({ name: theme.name, path: theme.sourcePath })),
		diagnostics: [...skills.diagnostics, ...prompts.diagnostics, ...themes.diagnostics]
			.map((diagnostic) => ({
				type: diagnostic.type,
				path: diagnostic.path,
				message: diagnostic.message,
			}))
			.concat(extensionDiagnostics),
	};
}

export {
	harnessCursorPath,
	getHarnessCursorStore,
	harnessResumeTokenPath,
	getHarnessResumeToken,
	setHarnessResumeToken,
	readHarnessSessionCursors,
	writeHarnessSessionCursors,
	getHarnessSessionCursors,
	setHarnessSessionCursors,
	listCommands,
	listSkills,
	resourceInventory,
};
