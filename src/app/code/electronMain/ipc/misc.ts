/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app, clipboard, dialog, shell, type BrowserWindow } from "electron";
import { wrapIpcHandler } from "./wrap";
import { setScaledTitleBarOverlay } from "../window/zoom";
import { saveWindowThemeIsDark } from "../../../platform/workspace/theme/electronMain/themeMainService";
import { Color } from "../../../base/common/color";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import * as fs from "node:fs/promises";
import { approveOpenPaths, approveSavePath, isApprovedOpenPath, requireApprovedSavePath } from "./savePathApproval";
import { agentHost, bindRendererEventEmitter, ensureAgentHostLoaded } from "./agent/agentHostProxy";
import { slotManager } from "../agent/slotManager";
import { readKnowledgeSources, readNotifyChannels, readPolicyConfig, readStorageSources, readSubagentsConfig, writeKnowledgeSources, writeNotifyChannels, writePolicyConfig, writeSubagentsConfig } from "../../../platform/agent/node/extensions/extensionResources";
import type { AppSubagentsConfig } from "../../../platform/agent/node/extensions/extensionResources";
import { dispatchMainNotifications } from "../window/notifications";
import { defaultAgentWorkspaceDir, ninsorAgentHome } from "../../../platform/agent/node/agent/agentPaths";
import { casdoorAuth } from "../authentication/casdoorAuth";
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
	modelId,
	normalizePromptContent,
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
	resolvedCwd,
	requiredStringArray,
	saveDialogOptions,
	stringValue,
	throwWorkspaceIpcError,
	toNinsorPermissionMode,
	writeAllowedRoot,
	type RecordValue,
} from "./validation";

export function registerMiscIpc(getWindow: () => BrowserWindow | null): void {
	const ensureAgentHost = async () => {
		await ensureAgentHostLoaded();
	};
	const currentWindow = () => getWindow();

	const resolvePassiveCwd = (): string => {
		const slotCwd = slotManager.getActiveCwd();
		if (typeof slotCwd === "string" && slotCwd.trim()) return slotCwd;
		if (slotManager.hasBuiltinActive()) {
			try {
				const hostCwd = agentHost.getCwd();
				if (typeof hostCwd === "string" && hostCwd.trim()) return hostCwd;
			} catch {
				// Fallback before host finishes initialization
			}
		}
		return defaultAgentWorkspaceDir();
	};
	const resolveOptionalSafeCwd = (input: RecordValue): string | null => {
		const explicitCwd = typeof input.cwd === "string" && input.cwd.trim() ? absolutePath(input.cwd, "cwd") : undefined;
		if (explicitCwd) return explicitCwd;
		const passive = resolvePassiveCwd();
		return passive && passive.trim() ? passive : null;
	};

	const resolveWriteRoot = async (candidate: unknown): Promise<string> => {
		const root = resolve(writeAllowedRoot(absolutePath(candidate, "workspaceRoot")));
		const allowed = new Set<string>([resolve(resolvePassiveCwd())]);
		for (const source of await readStorageSources()) {
			if (typeof source === "string" && source.trim()) allowed.add(resolve(source));
		}
		if (!allowed.has(root)) throw new Error("workspaceRoot must be a registered workspace");
		return root;
	};

		wrapIpcHandler("clipboard:read-text", () => clipboard.readText());
		wrapIpcHandler("clipboard:write-text", (_event, text: unknown) => {
			clipboard.writeText(stringValue(text, "text"));
		});
		wrapIpcHandler("dialog:open", async (_event, options?: Electron.OpenDialogOptions) => {
			const safeOptions = openDialogOptions(options);
			const win = currentWindow();
			const result = win
				? await dialog.showOpenDialog(win, safeOptions)
				: await dialog.showOpenDialog(safeOptions);
			if (!result.canceled) {
				approveOpenPaths(result.filePaths);
				return result.filePaths;
			}
			return null;
		});
		wrapIpcHandler("dialog:save", async (_event, options?: Electron.SaveDialogOptions) => {
			const safeOptions = saveDialogOptions(options);
			const win = currentWindow();
			const result = win
				? await dialog.showSaveDialog(win, safeOptions)
				: await dialog.showSaveDialog(safeOptions);
			return approveSavePath(result.canceled ? null : result.filePath ?? null);
		});
		
		wrapIpcHandler("window:minimize", () => currentWindow()?.minimize());
		wrapIpcHandler("window:toggle-maximize", () => currentWindow()?.isMaximized() ? currentWindow()?.unmaximize() : currentWindow()?.maximize());
		wrapIpcHandler("window:close", () => currentWindow()?.close());
		wrapIpcHandler("app:quit", () => app.quit());
		wrapIpcHandler("window:is-maximized", () => currentWindow()?.isMaximized() ?? false);
		wrapIpcHandler("window:set-titlebar-overlay", (_event, args: unknown) => {
			const input = recordValue(args, "titlebar overlay payload");
			const win = currentWindow();
			if (!win || win.isDestroyed()) return false;
			const color = requiredString(input.color, "titlebar overlay color");
			const symbolColor = requiredString(input.symbolColor, "titlebar overlay symbolColor");
			if (typeof input.isDark === "boolean") {
				saveWindowThemeIsDark(input.isDark);
			} else if (/^#[0-9a-f]{6}/i.test(color)) {
				saveWindowThemeIsDark(Color.fromHex(color.slice(0, 7)).isDarker());
			}
			void import("../window/computerUse")
				.then((m) => {
					m.syncFloatingCompanionTheme();
					m.syncCursorOverlayTheme();
				})
				.catch(() => undefined);
			return setScaledTitleBarOverlay(win, color, symbolColor);
		});
		wrapIpcHandler("debug:toggle-devtools", async () => {
			const contents = currentWindow()?.webContents;
			if (!contents) return false;
			if (contents.isDevToolsOpened()) {
				contents.closeDevTools();
				return false;
			}
			const opened = new Promise<void>((resolve) => {
				const timer = setTimeout(resolve, 2_000);
				contents.once("devtools-opened", () => {
					clearTimeout(timer);
					resolve();
				});
			});
			contents.openDevTools({ mode: "detach", activate: true });
			await opened;
			return contents.isDevToolsOpened();
		});
		wrapIpcHandler("debug:reload", () => {
			const win = currentWindow();
			if (!win || win.isDestroyed()) {
				console.warn("[app-pi] debug:reload ignored — no main window");
				return;
			}
			win.webContents.reload();
			return true;
		});
		wrapIpcHandler("debug:force-reload", () => {
			const win = currentWindow();
			if (!win || win.isDestroyed()) {
				console.warn("[app-pi] debug:force-reload ignored — no main window");
				return;
			}
			win.webContents.reloadIgnoringCache();
			return true;
		});
		wrapIpcHandler("window:edit", (_e, action: unknown) => {
			const win = currentWindow();
			if (!win || win.isDestroyed()) return false;
			const kind = typeof action === "string" ? action : "";
			if (kind === "undo") win.webContents.undo();
			else if (kind === "redo") win.webContents.redo();
			else if (kind === "cut") win.webContents.cut();
			else if (kind === "copy") win.webContents.copy();
			else if (kind === "paste") win.webContents.paste();
			else if (kind === "selectAll") win.webContents.selectAll();
			else return false;
			return true;
		});
		wrapIpcHandler("debug:info", () => {
			const win = currentWindow();
			return {
				url: win?.webContents.getURL() ?? "",
				webContentsId: win?.webContents.id ?? 0,
				readyState: win?.webContents.isLoading() ? "loading" : "complete",
				userAgent: win?.webContents.getUserAgent() ?? "",
			};
		});

		let folderTrustModule: typeof import("@app/folderTrust") | null = null;
		const folderTrust = async () => {
			folderTrustModule ??= await import("@app/folderTrust");
			if (!folderTrustModule.getFolderTrustStore()) {
				folderTrustModule.mountFolderTrust({ storagePath: join(ninsorAgentHome(), "folder-trust.json") });
			}
			return folderTrustModule.folderTrustHandlers;
		};
		wrapIpcHandler("folder-trust:list", async () => (await folderTrust()).list());
		wrapIpcHandler("folder-trust:is-trusted", async (_e, cwd: unknown) =>
			(await folderTrust()).isTrusted(requiredString(cwd, "cwd")));
		wrapIpcHandler("folder-trust:grant", async (_e, cwd: unknown) => {
			return (await folderTrust()).grant(requiredString(cwd, "cwd"));
		});
		wrapIpcHandler("folder-trust:revoke", async (_e, cwd: unknown) => {
			return (await folderTrust()).revoke(requiredString(cwd, "cwd"));
		});
		wrapIpcHandler("folder_trust_respond", async (_e, args: unknown) => {
			const input = recordValue(args, "folder trust payload");
			return (await folderTrust()).respond(
				requiredString(input.cwd, "cwd"),
				requiredBoolean(input.trusted, "trusted"),
			);
		});
		wrapIpcHandler("subagents:get-config", async () => {
			casdoorAuth.assertAuthorized({ capability: "team.workspace" });
			return readSubagentsConfig();
		});
		 
		wrapIpcHandler("subagents:set-config", async (_e, args: unknown) => {
			casdoorAuth.assertAuthorized({ capability: "team.workspace" });
			const input = recordValue(args, "subagents set-config payload");
			const patch: AppSubagentsConfig = {};
			if (input.maxDepth !== undefined) patch.maxDepth = optionalFiniteInteger(input.maxDepth, "maxDepth", 1, 1, 8);
			return writeSubagentsConfig(patch);
		});
		wrapIpcHandler("policy:get", async () => readPolicyConfig());
		wrapIpcHandler("policy:save", async (_e, args: unknown) => {
			casdoorAuth.assertAuthorized({ capability: "team.workspace" });
			const input = recordValue(args, "policy save payload");
			const policy = recordValue(input.policy, "policy");
			if (!Array.isArray(policy.rules)) throw new Error("policy.rules must be an array");
			return writePolicyConfig({ rules: policy.rules.map((rule, index) => {
				const item = recordValue(rule, `policy.rules[${index}]`);
				return {
					type: requiredString(item.type, `policy.rules[${index}].type`),
					value: item.value,
					...(item.priority === undefined ? {} : { priority: optionalFiniteInteger(item.priority, `policy.rules[${index}].priority`, 0, -100, 100) }),
					...(item.source === undefined ? {} : { source: stringValue(item.source, `policy.rules[${index}].source`) }),
				};
			}) });
		});
		wrapIpcHandler("notify-channels:list", async () => readNotifyChannels());
		wrapIpcHandler("notify-channels:save", async (_e, args: unknown) => {
			const input = recordValue(args, "notify channels save payload");
			if (!Array.isArray(input.channels)) throw new Error("channels must be an array");
			const channels = input.channels.map((entry, index) => {
				const channel = recordValue(entry, `channels[${index}]`);
				const kind = enumValue(channel.kind, `channels[${index}].kind`, ["slack-webhook", "discord-webhook", "generic-webhook", "email", "desktop"] as const);
				return {
					id: requiredString(channel.id, `channels[${index}].id`),
					label: requiredString(channel.label, `channels[${index}].label`),
					kind,
					...(channel.endpoint === undefined ? {} : { endpoint: requiredString(channel.endpoint, `channels[${index}].endpoint`) }),
					enabled: requiredBoolean(channel.enabled, `channels[${index}].enabled`),
				};
			});
			return writeNotifyChannels(channels);
		});
		wrapIpcHandler("notify:dispatch", async (_e, args: unknown) => {
			const input = recordValue(args, "notification dispatch payload");
			const message = recordValue(input.message, "notification message");
			return dispatchMainNotifications(await readNotifyChannels(), {
				title: requiredString(message.title, "message.title"),
				...(message.body === undefined ? {} : { body: stringValue(message.body, "message.body") }),
				...(message.level === undefined ? {} : { level: enumValue(message.level, "message.level", ["info", "warn", "error"] as const) }),
				...(message.sessionId === undefined ? {} : { sessionId: requiredString(message.sessionId, "message.sessionId") }),
			});
		});
		wrapIpcHandler("knowledge-sources:list", async () => readKnowledgeSources());
		wrapIpcHandler("knowledge-sources:save", async (_e, args: unknown) => {
			const input = recordValue(args, "knowledge sources save payload");
			if (!Array.isArray(input.sources)) throw new Error("sources must be an array");
			const sources = input.sources.map((source, index) => {
				const value = requiredString(source, `sources[${index}]`);
				if (!isAbsolute(value)) throw new Error(`sources[${index}] must be absolute`);
				return value;
			});
			return writeKnowledgeSources([...new Set(sources)]);
		});
		wrapIpcHandler("teams:create", async (_e, args: unknown) => {
			const input = recordValue(args, "team create payload");
			const { teamToolsHandlers } = await import("@app/teamTeam");
			return teamToolsHandlers.create(requiredString(input.goal, "goal"), input.size === undefined ? "medium" : enumValue(input.size, "size", ["small", "medium", "large"] as const));
		});
		wrapIpcHandler("teams:status", async (_e, teamId: unknown) => {
			const { teamToolsHandlers } = await import("@app/teamTeam");
			return teamToolsHandlers.status(requiredString(teamId, "teamId"));
		});
		wrapIpcHandler("teams:delete", async (_e, teamId: unknown) => {
			const { teamToolsHandlers } = await import("@app/teamTeam");
			return teamToolsHandlers.delete(requiredString(teamId, "teamId"));
		});
		wrapIpcHandler("shellfs:open-url", async (_e, url: string) => {
			const { shellFsHandlers } = await import("@app/fsFsLocal");
			return shellFsHandlers.openUrl(httpUrl(url, "url"));
		});
		wrapIpcHandler("shellfs:open-path", async (_e, args: unknown) => {
			const { shellFsHandlers } = await import("@app/fsFsLocal");
			const input = recordValue(args, "open path payload");
			return shellFsHandlers.openPath(requiredString(input.path, "path"), resolveOptionalSafeCwd(input));
		});
		wrapIpcHandler("shellfs:reveal", async (_e, args: unknown) => {
			const { shellFsHandlers } = await import("@app/fsFsLocal");
			const input = recordValue(args, "reveal payload");
			return shellFsHandlers.reveal(requiredString(input.path, "path"), resolveOptionalSafeCwd(input));
		});
		wrapIpcHandler("shellfs:stat", async (_e, args: unknown) => {
			const { shellFsHandlers } = await import("@app/fsFsLocal");
			const input = recordValue(args, "stat payload");
			return shellFsHandlers.stat(requiredString(input.path, "path"), resolveOptionalSafeCwd(input));
		});
		wrapIpcHandler("shellfs:read-text", async (_e, args: { path: string; cwd?: string; maxBytes?: number }) => {
			const { shellFsHandlers } = await import("@app/fsFsLocal");
			const input = recordValue(args, "read text payload");
			const pathValue = requiredString(input.path, "path");
			const maxBytes = input.maxBytes === undefined || input.maxBytes === null
				? undefined
				: optionalFiniteInteger(input.maxBytes, "maxBytes", 256 * 1024, 1, 50 * 1024 * 1024);
			if (isApprovedOpenPath(pathValue)) {
				const resolved = resolve(pathValue);
				const st = await fs.stat(resolved, { throwIfNoEntry: false });
				if (!st) throw new Error(`File does not exist: ${resolved}`);
				if (!st.isFile()) throw new Error(`Not a file: ${resolved}`);
				const cap = maxBytes ?? 256 * 1024;
				const handle = await fs.open(resolved, "r");
				let text = "";
				try {
					const buf = Buffer.allocUnsafe(cap);
					const { bytesRead } = await handle.read(buf, 0, cap, 0);
					const truncated = st.size > cap;
					text = buf.subarray(0, bytesRead).toString("utf-8");
					if (truncated) text += "\n\n...(truncated for preview)";
				} finally {
					await handle.close();
				}
				return text;
			}
			const cwd = resolveOptionalSafeCwd(input);
			if (cwd && resolve(cwd) === resolve(cwd, "..")) throw new Error("cwd cannot be the filesystem root");
			return shellFsHandlers.readTextFile(pathValue, cwd, maxBytes);
		});
		wrapIpcHandler("shellfs:read-file-base64", async (_e, args: { path: string; cwd?: string; maxBytes?: number }) => {
			const { shellFsHandlers } = await import("@app/fsFsLocal");
			const input = recordValue(args, "read file payload");
			const pathValue = requiredString(input.path, "path");
			const maxBytes = optionalFiniteInteger(input.maxBytes, "maxBytes", 20 * 1024 * 1024, 1, 50 * 1024 * 1024);
			if (isApprovedOpenPath(pathValue)) {
				const resolved = resolve(pathValue);
				const st = await fs.stat(resolved, { throwIfNoEntry: false });
				if (!st) throw new Error(`File does not exist: ${resolved}`);
				if (!st.isFile()) throw new Error(`Not a file: ${resolved}`);
				if (st.size > maxBytes) throw new Error(`file exceeds maxBytes (${maxBytes})`);
				const data = await fs.readFile(resolved);
				return data.toString("base64");
			}
			const cwd = resolveOptionalSafeCwd(input);
			return shellFsHandlers.readFileBase64(pathValue, cwd, maxBytes);
		});
		wrapIpcHandler("shellfs:write-text", async (_e, args: unknown) => {
			const { shellFsHandlers } = await import("@app/fsFsLocal");
			const input = recordValue(args, "write text payload");
			const pathValue = requiredString(input.path, "path");
			const content = stringValue(input.content, "content");
			const rootCandidate = input.workspaceRoot ?? input.cwd;
			return shellFsHandlers.writeTextFile(pathValue, content, await resolveWriteRoot(rootCandidate));
		});
		wrapIpcHandler("shellfs:export-text", async (_e, args: unknown) => {
			const { shellFsHandlers } = await import("@app/fsFsLocal");
			const input = recordValue(args, "export text payload");
			return shellFsHandlers.exportTextFile(requireApprovedSavePath(absolutePath(input.path, "path")), stringValue(input.content, "content"));
		});
		wrapIpcHandler("shellfs:import-file", async (_e, args: unknown) => {
			const input = recordValue(args, "import file payload");
			const sourcePath = absolutePath(input.sourcePath, "sourcePath");
			const workspaceRoot = await resolveWriteRoot(input.workspaceRoot);
			const sourceStat = await fs.stat(sourcePath);
			if (!sourceStat.isFile()) throw new Error("sourcePath must be a file");
			const requestedName = input.fileName === undefined ? sourcePath.split(/[\\/]/).pop() : requiredString(input.fileName, "fileName");
			if (!requestedName || requestedName === "." || requestedName === ".." || /[\\/]/.test(requestedName)) throw new Error("fileName is invalid");
			const destination = resolve(workspaceRoot, requestedName);
			const realRoot = await fs.realpath(workspaceRoot).catch(() => workspaceRoot);
			const realDest = await fs.realpath(destination).catch(() => destination);
			const cmpRoot = process.platform === "win32" ? realRoot.toLowerCase() : realRoot;
			const cmpDest = process.platform === "win32" ? realDest.toLowerCase() : realDest;
			const destRel = relative(cmpRoot, cmpDest);
			if (destRel.startsWith("..") || isAbsolute(destRel)) throw new Error("destination is outside workspace");
			await fs.copyFile(sourcePath, destination);
			return { path: destination, size: sourceStat.size, name: requestedName };
		});
		wrapIpcHandler("shellfs:remove", async (_e, args: unknown) => {
			const input = recordValue(args, "remove path payload");
			const workspaceRoot = await resolveWriteRoot(input.workspaceRoot);
			const target = resolve(workspaceRoot, requiredString(input.path, "path"));
			const realRoot = await fs.realpath(workspaceRoot).catch(() => workspaceRoot);
			const realTarget = await fs.realpath(target).catch(() => target);
			const cmpRoot = process.platform === "win32" ? realRoot.toLowerCase() : realRoot;
			const cmpTarget = process.platform === "win32" ? realTarget.toLowerCase() : realTarget;
			const rel = relative(cmpRoot, cmpTarget);
			if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) throw new Error("path is outside workspace");
			await fs.rm(target, { recursive: true, force: false });
			return { ok: true };
		});
		wrapIpcHandler("inspiration_generate", async (_e, args: unknown) => {
			await ensureAgentHost();
			const input = recordValue(args, "inspiration payload");
			const request = input.request === undefined ? {} : recordValue(input.request, "request");
			const count = optionalFiniteInteger(request.count, "count", 1, 1, 20);
			return (agentHost as any).inspirationGenerate(
				request.category === undefined ? "general" : requiredString(request.category, "category"),
				count,
				request.cwd === undefined ? undefined : absolutePath(request.cwd, "cwd"),
			);
		});
		wrapIpcHandler("shellfs:mkdir", async (_e, args: unknown) => {
			const { shellFsHandlers } = await import("@app/fsFsLocal");
			const input = recordValue(args, "make directory payload");
			return shellFsHandlers.makeDirectory(requiredString(input.path, "path"), await resolveWriteRoot(input.workspaceRoot));
		});
		wrapIpcHandler("shellfs:list-dir", async (_e, args: unknown) => {
			const { shellFsHandlers } = await import("@app/fsFsLocal");
			const input = recordValue(args, "list directory payload");
			return shellFsHandlers.listDir(requiredString(input.path, "path"), resolvedCwd(input, resolvePassiveCwd), optionalFiniteInteger(input.maxEntries, "maxEntries", 2000, 1, 10000));
		});
		wrapIpcHandler("shellfs:browse-directory", async (_e, args: unknown) => {
			const { shellFsHandlers } = await import("@app/fsFsLocal");
			if (typeof args === "string") return shellFsHandlers.browseDirectory(requiredString(args, "path"), resolvePassiveCwd());
			const input = recordValue(args, "browse directory payload");
			return shellFsHandlers.browseDirectory(requiredString(input.path, "path"), resolvedCwd(input, resolvePassiveCwd));
		});
		wrapIpcHandler("list_dir", async (_e, args: unknown) => {
			const { shellFsHandlers } = await import("@app/fsFsLocal");
			const input = recordValue(args, "list directory payload");
			return shellFsHandlers.listDir(requiredString(input.path, "path"), resolvedCwd(input, resolvePassiveCwd), optionalFiniteInteger(input.maxEntries, "maxEntries", 2000, 1, 10000));
		});
		wrapIpcHandler("open_url", async (_e, args: { url: string } | string) => {
			const url = httpUrl(typeof args === "string" ? args : recordValue(args, "open URL payload").url, "url");
			await shell.openExternal(url);
		});
		wrapIpcHandler("export_text_file", async (_e, args: unknown) => {
			const { shellFsHandlers } = await import("@app/fsFsLocal");
			const input = recordValue(args, "export text payload");
			return shellFsHandlers.exportTextFile(requireApprovedSavePath(absolutePath(input.path, "path")), stringValue(input.content, "content"));
		});
		wrapIpcHandler("shell:open-external", async (_e, args: { url: string } | string) => {
			const url = httpUrl(typeof args === "string" ? args : recordValue(args, "open external URL payload").url, "url");
			await shell.openExternal(url);
			return { ok: true };
		});

		wrapIpcHandler("subagents_config_get", async () => readSubagentsConfig());
		wrapIpcHandler("subagents_config_save", async (_e, args: unknown) => {
			casdoorAuth.assertAuthorized({ capability: "team.workspace" });
			const input = recordValue(args, "subagents_config_save payload");
			const patch: AppSubagentsConfig = {};
			if (input.maxDepth !== undefined) patch.maxDepth = optionalFiniteInteger(input.maxDepth, "maxDepth", 1, 1, 8);
			return writeSubagentsConfig(patch);
		});

		wrapIpcHandler("calendar:list", async (_e, args?: { from?: string; to?: string; roomId?: string; contextRef?: string }) => {
			const input = args === undefined ? {} : recordValue(args, "calendar list payload");
			const { calendarHandlers } = await import("@app/capabilityCalendar");
			return calendarHandlers.list({
				...(input.from === undefined ? {} : { from: requiredString(input.from, "from") }),
				...(input.to === undefined ? {} : { to: requiredString(input.to, "to") }),
				...(input.roomId === undefined ? {} : { roomId: requiredString(input.roomId, "roomId") }),
				...(input.contextRef === undefined ? {} : { contextRef: requiredString(input.contextRef, "contextRef") }),
			});
		});
		wrapIpcHandler("calendar:create", async (_e, args: unknown) => {
			const input = recordValue(args, "calendar create payload");
			const { calendarHandlers } = await import("@app/capabilityCalendar");
			return calendarHandlers.create({
				title: requiredString(input.title, "title"),
				start: requiredString(input.start, "start"),
				end: requiredString(input.end, "end"),
				...(input.timeZone === undefined ? {} : { timeZone: requiredString(input.timeZone, "timeZone") }),
				...(input.allDay === undefined ? {} : { allDay: requiredBoolean(input.allDay, "allDay") }),
				...(input.status === undefined ? {} : { status: enumValue(input.status, "status", ["confirmed", "tentative", "cancelled"] as const) }),
				...(input.roomId === undefined ? {} : { roomId: requiredString(input.roomId, "roomId") }),
				...(input.contextRefs === undefined ? {} : { contextRefs: requiredStringArray(input.contextRefs, "contextRefs") }),
				...(input.description === undefined ? {} : { description: requiredString(input.description, "description") }),
				...(input.location === undefined ? {} : { location: requiredString(input.location, "location") }),
				...(input.attendees === undefined ? {} : { attendees: requiredStringArray(input.attendees, "attendees") }),
			});
		});
		wrapIpcHandler("calendar:update", async (_e, args: unknown) => {
			const input = recordValue(args, "calendar update payload");
			const patch = recordValue(input.patch, "calendar update patch");
			const { calendarHandlers } = await import("@app/capabilityCalendar");
			return calendarHandlers.update(requiredString(input.id, "id"), {
				...(patch.title === undefined ? {} : { title: requiredString(patch.title, "patch.title") }),
				...(patch.start === undefined ? {} : { start: requiredString(patch.start, "patch.start") }),
				...(patch.end === undefined ? {} : { end: requiredString(patch.end, "patch.end") }),
				...(patch.timeZone === undefined ? {} : { timeZone: requiredString(patch.timeZone, "patch.timeZone") }),
				...(patch.allDay === undefined ? {} : { allDay: requiredBoolean(patch.allDay, "patch.allDay") }),
				...(patch.status === undefined ? {} : { status: enumValue(patch.status, "patch.status", ["confirmed", "tentative", "cancelled"] as const) }),
				...(patch.contextRefs === undefined ? {} : { contextRefs: requiredStringArray(patch.contextRefs, "patch.contextRefs") }),
				...(patch.description === undefined ? {} : { description: requiredString(patch.description, "patch.description") }),
				...(patch.location === undefined ? {} : { location: requiredString(patch.location, "patch.location") }),
				...(patch.attendees === undefined ? {} : { attendees: requiredStringArray(patch.attendees, "patch.attendees") }),
			});
		});
		wrapIpcHandler("calendar:delete", async (_e, id: string) => {
			const { calendarHandlers } = await import("@app/capabilityCalendar");
			return calendarHandlers.remove(requiredString(id, "id"));
		});
		wrapIpcHandler("permission:list", async () => {
			casdoorAuth.assertAuthorized({ capability: "team.workspace" });
			const { agentPermissionBridge: permissionHandlers } = await import("../../../platform/agent/node/permissions/agentPermissionBridge");
			return permissionHandlers.readRules();
		});
		wrapIpcHandler("permission:save", async (_e, rules: unknown) => {
			casdoorAuth.assertAuthorized({ capability: "team.workspace" });
			const { agentPermissionBridge: permissionHandlers } = await import("../../../platform/agent/node/permissions/agentPermissionBridge");
			return permissionHandlers.writeRules(permissionRules(rules) as never);
		});
		wrapIpcHandler("permission:mode-get", async () => {
			casdoorAuth.assertAuthorized({ capability: "team.workspace" });
			const { agentPermissionBridge: permissionHandlers } = await import("../../../platform/agent/node/permissions/agentPermissionBridge");
			return fromNinsorPermissionMode(await permissionHandlers.readMode());
		});
		wrapIpcHandler("permission:mode-set", async (_e, mode: unknown) => {
			casdoorAuth.assertAuthorized({ capability: "team.workspace" });
			const { agentPermissionBridge: permissionHandlers } = await import("../../../platform/agent/node/permissions/agentPermissionBridge");
			return permissionHandlers.writeMode(toNinsorPermissionMode(publicPermissionMode(mode)));
		});
		wrapIpcHandler("settings:export-bundle", async () => {
			const { readAgentDefaults } = await import("../../../platform/agent/node/extensions/extensionResources");
			const { getAgentRuntimeConfig } = await import("../../../platform/agent/node/agent/agentRuntimeConfig");
			const { readProviderMetaMap } = await import("../../../platform/agent/node/providers");
			const [defaults, runtimeConfig, providerMeta] = await Promise.all([
				readAgentDefaults(),
				Promise.resolve(getAgentRuntimeConfig()),
				readProviderMetaMap(),
			]);
			return {
				version: 1,
				exportedAt: new Date().toISOString(),
				defaults,
				runtimeConfig,
				providerMeta,
			};
		});
		wrapIpcHandler("settings:import-bundle", async (_e, args: unknown) => {
			const input = recordValue(args, "settings import payload");
			const { writeAgentDefaults } = await import("../../../platform/agent/node/extensions/extensionResources");
			const { updateAgentRuntimeConfig } = await import("../../../platform/agent/node/agent/agentRuntimeConfig");
			const { emitRendererEvent } = await import("./agent/agentHostProxy");
			const providerMeta = Object.prototype.hasOwnProperty.call(input, "providerMeta")
				? (await import("../../../platform/agent/node/providers")).parseProviderMetaMap(input.providerMeta)
				: undefined;
			if (input.defaults && typeof input.defaults === "object") {
				const savedDefaults = await writeAgentDefaults(input.defaults as Record<string, unknown>);
				emitRendererEvent("app://defaults-changed", savedDefaults);
			}
			if (input.runtimeConfig && typeof input.runtimeConfig === "object") {
				const savedRuntime = updateAgentRuntimeConfig(input.runtimeConfig as Record<string, unknown>);
				emitRendererEvent("app://agent-runtime-config-changed", savedRuntime);
			}
			if (providerMeta) {
				const { restoreProviderMetaMap } = await import("../../../platform/agent/node/providers");
				await restoreProviderMetaMap(providerMeta);
			}
			return { imported: true };
		});
		wrapIpcHandler("computerUse:companion-state", async () => {
			const { getCompanionState } = await import("../window/computerUse");
			return getCompanionState();
		});
		wrapIpcHandler("computerUse:cursor-state", async () => {
			const { getCursorOverlayState } = await import("../window/computerUse");
			return getCursorOverlayState();
		});
		wrapIpcHandler("computerUse:companion-move", async (_e, args: unknown) => {
			const input = recordValue(args, "companion move payload");
			const { moveCompanionWindow } = await import("../window/computerUse");
			const deltaX = typeof input.deltaX === "number" && Number.isFinite(input.deltaX) ? input.deltaX : 0;
			const deltaY = typeof input.deltaY === "number" && Number.isFinite(input.deltaY) ? input.deltaY : 0;
			moveCompanionWindow(deltaX, deltaY);
			return { ok: true };
		});
		wrapIpcHandler("computerUse:companion-resize", async (_e, args: unknown) => {
			const input = recordValue(args, "companion resize payload");
			const { resizeCompanionWindow } = await import("../window/computerUse");
			const delta = typeof input.delta === "number" && Number.isFinite(input.delta) ? input.delta : 0;
			resizeCompanionWindow(delta);
			return { ok: true };
		});
		wrapIpcHandler("computerUse:companion-stop", async () => {
			const { triggerCompanionStop } = await import("../window/computerUse");
			triggerCompanionStop();
			return { ok: true };
		});
		wrapIpcHandler("computerUse:companion-dismiss", async () => {
			const { dismissFloatingCompanion } = await import("../window/computerUse");
			dismissFloatingCompanion();
			return { ok: true };
		});
}
