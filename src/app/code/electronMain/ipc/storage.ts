/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain, type BrowserWindow } from "electron";
import { confirmDangerousAction } from "./nativeConfirm";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { readStorageSources, writeStorageSources } from "../../../platform/agent/node/extensions/extensionResources";
import {
  rendererList,
  rendererRead,
  rendererRemove,
  rendererWriteVersioned,
} from "../bootstrap/rendererStorage";
import { loadCollaborationBootstrap, loadTaskBootstrap, loadWorkspaceBootstrap, recentStorageMetrics } from "../bootstrap/workspaceBootstrap";
import { closeStorage, openStorage, agentHome } from "@app/storage";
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

export function registerStorageIpc(getWindow: () => BrowserWindow | null): void {

		ipcMain.handle("storage:backup-create", async () => {
			const { createStorageBackup } = await import("@app/storage");
			return createStorageBackup(join(agentHome(), "app.sqlite"));
		});
		ipcMain.handle("storage:backup-restore", async (_e, args: unknown) => {
			const input = recordValue(args ?? {}, "storage:backup-restore payload");
			const backupPath = absolutePath(input.backupPath, "backupPath");
			const { basename } = await import("node:path");
			const { existsSync, statSync } = await import("node:fs");
			if (!existsSync(backupPath)) throw new Error(`Backup file does not exist: ${backupPath}`);
			if (!statSync(backupPath).isFile()) throw new Error(`Backup path is not a file: ${backupPath}`);
			await confirmDangerousAction({
				window: getWindow(),
				title: "Restore Backup",
				message: "The application requests to overwrite current data with a backup",
				detail: `Backup file: ${basename(backupPath)}\nCurrent data will be moved to .pre-restore-<timestamp> and take effect after restarting the application.`,
				confirmLabel: "Allow Restore",
			});
			const { stageStorageRestore } = await import("@app/storage");
			const staged = await stageStorageRestore({
				backupPath,
				databasePath: join(agentHome(), "app.sqlite"),
			});
			return { ok: true, stagedPath: staged.stagedPath, schemaVersion: staged.schemaVersion, requiresRestart: true };
		});
		ipcMain.handle("storage-sources:list", async () => readStorageSources());
		ipcMain.handle("storage-sources:save", async (_e, args: unknown) => {
			const input = recordValue(args, "storage sources save payload");
			if (!Array.isArray(input.sources)) throw new Error("sources must be an array");

			const sources = input.sources.map((source, index) => writeAllowedRoot(absolutePath(source, `sources[${index}]`)));
			return writeStorageSources([...new Set(sources)]);
		});
		ipcMain.handle("storage:renderer-read", async (_e, args: unknown) => {
			const payload = recordValue(args ?? {}, "storage:renderer-read payload");
			return rendererRead({ namespace: requiredString(payload.namespace, "namespace"), key: requiredString(payload.key, "key") });
		});
		ipcMain.handle("storage:renderer-list", async (_e, args: unknown) => {
			const payload = recordValue(args ?? {}, "storage:renderer-list payload");
			return rendererList({ namespace: requiredString(payload.namespace, "namespace") });
		});
		ipcMain.handle("storage:renderer-write", async (_e, args: unknown) => {
			const payload = recordValue(args ?? {}, "storage:renderer-write payload");
			const version = payload.version === undefined ? 1 : numberValue(payload.version, "version");
			const expectedVersion = payload.expectedVersion === undefined ? undefined : numberValue(payload.expectedVersion, "expectedVersion");
			return rendererWriteVersioned({
				namespace: requiredString(payload.namespace, "namespace"),
				key: requiredString(payload.key, "key"),
				value: payload.value,
				version,
				expectedVersion,
			});
		});
		ipcMain.handle("storage:renderer-remove", async (_e, args: unknown) => {
			const payload = recordValue(args ?? {}, "storage:renderer-remove payload");
			return rendererRemove({ namespace: requiredString(payload.namespace, "namespace"), key: requiredString(payload.key, "key") });
		});
		ipcMain.handle("storage:metrics", async () => {
			const path = join(agentHome(), "app.sqlite");
			try {
				const opened = await openStorage({ filePath: path, appVersion: "app-ipc-metrics" });
				try {
					return { ok: true, snapshot: opened.driver.healthSnapshot() };
				} finally {
					await closeStorage(Promise.resolve(opened));
				}
			} catch (error) {
				return { ok: false, error: String(error instanceof Error ? error.message : error) };
			}
		});
		ipcMain.handle("storage:metrics-history", async (_e, args: unknown) => {
			const limit = args && typeof args === "object" && "limit" in args && typeof (args as { limit?: unknown }).limit === "number"
				? Math.max(0, Math.min(64, Math.floor((args as { limit: number }).limit)))
				: 8;
			return { ok: true, history: recentStorageMetrics(limit) };
		});
		ipcMain.handle("storage:workspace-bootstrap", async () => {
			try {
				return { ok: true, snapshot: await loadWorkspaceBootstrap() };
			} catch (error) {
				return { ok: false, error: String(error instanceof Error ? error.message : error) };
			}
		});
		ipcMain.handle("storage:task-bootstrap", async (_e, args: unknown) => {
			const payload = recordValue(args ?? {}, "storage:task-bootstrap payload");
			const sessionId = requiredString(payload.sessionId, "sessionId");
			try {
				return { ok: true, snapshot: await loadTaskBootstrap(sessionId) };
			} catch (error) {
				return { ok: false, error: String(error instanceof Error ? error.message : error) };
			}
		});

		ipcMain.handle("storage:collaboration-bootstrap", async () => {
			try {
				return { ok: true, snapshot: loadCollaborationBootstrap() };
			} catch (error) {
				return { ok: false, error: String(error instanceof Error ? error.message : error) };
			}
		});
}
