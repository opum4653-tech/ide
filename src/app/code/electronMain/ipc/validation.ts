/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { z } from "zod";
import { readPolicyConfig } from "../host/ninsorAgent/ninsorAgentResources";
import {
	WorkspaceInvalidPathError,
	WorkspaceMoveInvalidError,
	WorkspaceNameConflictError,
	WorkspaceOrderInvalidError,
	WorkspaceTitleInvalidError,
	WorkspaceUnknownSessionError,
} from "../deepseek/deepseekRuntime";

export type RecordValue = Record<string, unknown>;
export type PublicPermissionMode = (typeof permissionModes)[number];
export type WorkspaceIpcError = Error & { code?: string; details?: Record<string, unknown> };
export const permissionModes = ["agent", "plan", "debug", "ask"] as const;

export function throwWorkspaceIpcError(error: unknown, details: Record<string, unknown> = {}): never {
	const source = error instanceof Error ? error : new Error(String(error));
	const normalized = source as WorkspaceIpcError;
	if (error instanceof WorkspaceInvalidPathError) {
		normalized.code = "workspace-invalid-path";
		normalized.details = { path: error.path };
	} else if (error instanceof WorkspaceNameConflictError) {
		normalized.code = "workspace-name-conflict";
		normalized.details = { name: error.workspaceName };
	} else if (error instanceof WorkspaceTitleInvalidError) {
		normalized.code = "bad-request";
		normalized.details = {};
	} else if (error instanceof WorkspaceUnknownSessionError) {
		normalized.code = "session-not-found";
		normalized.details = { sessionId: error.sessionId };
	} else if (error instanceof WorkspaceMoveInvalidError) {
		normalized.code = "workspace-move-invalid";
		normalized.details = details;
	} else if (error instanceof WorkspaceOrderInvalidError) {
		normalized.code = "workspace-not-found";
		normalized.details = { workspaceId: error.workspaceId };
	} else {
		normalized.code ??= "internal";
		normalized.details ??= details;
	}
	normalized.name = `AppWorkspaceError:${normalized.code}`;
	throw normalized;
}

export function recordValue(value: unknown, label: string): RecordValue {
	if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object`);
	return value as RecordValue;
}

export function requiredString(value: unknown, label: string): string {
	if (typeof value !== "string" || !value.trim()) throw new Error(`${label} must be a non-empty string`);
	return value.trim();
}

export function stringValue(value: unknown, label: string): string {
	if (typeof value !== "string") throw new Error(`${label} must be a string`);
	return value;
}

export function numberValue(value: unknown, label: string): number {
	if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${label} must be a finite number`);
	return value;
}

export function normalizePromptContent(value: unknown): Array<
	| { type: "text"; text: string }
	| { type: "image"; mediaType: string; data: string; name?: string }
	| { type: "file"; mediaType: string; data: string; name?: string }
> {
	if (!Array.isArray(value) || value.length === 0) throw new Error("action.content must be a non-empty array");
	return value.map((part, index) => {
		const entry = recordValue(part, `action.content[${index}]`);
		const type = enumValue(entry.type, `action.content[${index}].type`, ["text", "image", "file"] as const);
		if (type === "text") return { type, text: requiredString(entry.text, `action.content[${index}].text`) };
		const mediaType = requiredString(entry.mediaType, `action.content[${index}].mediaType`);
		const data = requiredString(entry.data, `action.content[${index}].data`);
		return {
			type,
			mediaType,
			data,
			...(entry.name === undefined ? {} : { name: requiredString(entry.name, `action.content[${index}].name`) }),
		};
	});
}

export function optionalString(value: unknown, label: string): string | undefined {
	if (value === undefined || value === null) return undefined;
	return requiredString(value, label);
}

export function requiredBoolean(value: unknown, label: string): boolean {
	if (typeof value !== "boolean") throw new Error(`${label} must be a boolean`);
	return value;
}

function zodParse<T>(schema: z.ZodType<T>, value: unknown, errorMessage: string): T {
	const parsed = schema.safeParse(value);
	if (!parsed.success) throw new Error(errorMessage);
	return parsed.data;
}

const nonEmptyTrimmedString = z.string().refine((text) => text.trim().length > 0).transform((text) => text.trim());

export function optionalFiniteInteger(value: unknown, label: string, fallback: number, min: number, max: number): number {
	if (value === undefined || value === null) return fallback;
	return zodParse(z.number().int().min(min).max(max), value, `${label} must be an integer between ${min} and ${max}`);
}

export function emailRuleSchedule(value: unknown): { intervalMinutes: number; nextRunAt?: string } {
	const input = recordValue(value, "email rule schedule");
	const intervalMinutes = optionalFiniteInteger(input.intervalMinutes, "email rule schedule intervalMinutes", 60, 15, 7 * 24 * 60);
	if (input.nextRunAt === undefined || input.nextRunAt === null) return { intervalMinutes };
	const nextRunAt = requiredString(input.nextRunAt, "email rule schedule nextRunAt");
	zodParse(z.string().refine((text) => Number.isFinite(Date.parse(text))), nextRunAt, "email rule schedule nextRunAt must be a valid date");
	return { intervalMinutes, nextRunAt };
}

export function optionalNonNegativeIntegerArray(value: unknown, label: string): number[] | undefined {
	if (value === undefined || value === null) return undefined;
	return zodParse(z.array(z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)), value, `${label} must be an array of non-negative integers`);
}

export function optionalFiniteNumber(value: unknown, label: string, fallback: number, min: number, max: number): number {
	if (value === undefined || value === null) return fallback;
	return zodParse(z.number().finite().min(min).max(max), value, `${label} must be a number between ${min} and ${max}`);
}

export function absolutePath(value: unknown, label: string): string {
	const result = requiredString(value, label);
	return zodParse(z.string().refine((text) => isAbsolute(text)), result, `${label} must be an absolute path`);
}

export function dialogDefaultPath(value: unknown, label: string): string | undefined {
	if (value === undefined || value === null) return undefined;
	const raw = zodParse(z.string(), value, `${label} must be a string`).trim();
	if (!raw) return undefined;
	const expanded = raw === "~" ? homedir() : raw.startsWith("~/") ? join(homedir(), raw.slice(2)) : raw;
	return isAbsolute(expanded) ? expanded : undefined;
}

export function enumValue<T extends string>(value: unknown, label: string, values: readonly T[]): T {
	return zodParse(z.enum(values as [T, ...T[]]), value, `${label} is invalid`);
}

function optionalEnumValue<T extends string>(value: unknown, label: string, values: readonly T[]): T | undefined {
	if (value === undefined || value === null) return undefined;
	return enumValue(value, label, values);
}

function optionalAbsolutePath(value: unknown, label: string, fallback?: string): string {
	if (value === undefined || value === null) return requiredString(fallback ?? "/", label);
	return absolutePath(value, label);
}

export function optionalStringArray(value: unknown, label: string): string[] | undefined {
	if (value === undefined || value === null) return undefined;
	return zodParse(z.array(nonEmptyTrimmedString), value, `${label} must be an array of non-empty strings`);
}

export function requiredStringArray(value: unknown, label: string): string[] {
	return zodParse(z.array(nonEmptyTrimmedString).min(1), value, `${label} must contain at least one value`);
}

function optionalProperty<K extends string, V>(key: K, value: V | undefined): Record<K, V> | Record<string, never> {
	return value === undefined ? {} : { [key]: value } as Record<K, V>;
}

const emailAddressSchema = z.object({
	address: z.email(),
	name: nonEmptyTrimmedString.optional(),
});

function emailAddressValue(value: unknown, label: string): { address: string; name?: string } {
	const input = recordValue(value, label);
	return zodParse(
		emailAddressSchema,
		{
			address: requiredString(input.address ?? input.email, `${label}.address`),
			...(input.name === undefined ? {} : { name: requiredString(input.name, `${label}.name`) }),
		},
		`${label}.address must be a valid email address`,
	);
}

function emailAddressArray(value: unknown, label: string, required = false): Array<{ address: string; name?: string }> {
	if (value === undefined || value === null) {
		if (required) throw new Error(`${label} must be an array`);
		return [];
	}
	if (!Array.isArray(value)) throw new Error(`${label} must be an array`);
	return value.map((entry, index) => emailAddressValue(entry, `${label}[${index}]`));
}

const emailSearchSchema = z.object({
	accountId: nonEmptyTrimmedString.optional(),
	query: z.string().optional(),
	folder: z.enum(["inbox", "sent", "drafts", "archive", "trash", "spam", "starred", "important", "snoozed", "custom"]).optional(),
	labelId: nonEmptyTrimmedString.optional(),
	tags: z.array(nonEmptyTrimmedString).min(1).optional(),
	tagMatch: z.enum(["any", "all"]).optional(),
	from: nonEmptyTrimmedString.optional(),
	to: nonEmptyTrimmedString.optional(),
	unread: z.boolean().optional(),
	hasAttachment: z.boolean().optional(),
	since: nonEmptyTrimmedString.optional(),
	until: nonEmptyTrimmedString.optional(),
	limit: z.number().int().min(1).max(200).optional(),
	cursor: nonEmptyTrimmedString.optional(),
});

export function emailSearchPayload(value: unknown): Record<string, unknown> {
	const input = recordValue(value, "email threads payload");
	return zodParse(emailSearchSchema, input, "email threads payload is invalid");
}

const emailTagMutationSchema = z.object({
	accountId: nonEmptyTrimmedString,
	threadId: nonEmptyTrimmedString,
	tagNames: z.array(nonEmptyTrimmedString).min(1),
	mode: z.enum(["add", "remove", "replace"]).optional(),
});

export function emailTagMutationPayload(value: unknown): Record<string, unknown> {
	const input = recordValue(value, "email workspace-tags payload");
	return zodParse(emailTagMutationSchema, input, "email workspace-tags payload is invalid");
}

const emailMutationSchema = z.object({
	accountId: nonEmptyTrimmedString,
	threadId: nonEmptyTrimmedString,
	kind: z.enum(["mark-read", "mark-unread", "archive", "restore", "label", "star", "trash", "spam", "snooze"]),
	labelId: nonEmptyTrimmedString.optional(),
	threadIds: z.array(nonEmptyTrimmedString).min(1).optional(),
	value: z.boolean().optional(),
	dryRun: z.boolean().optional(),
	sampleLimit: z.number().int().min(1).max(20).optional(),
	confirmed: z.boolean().optional(),
	snoozeUntil: nonEmptyTrimmedString.optional(),
});

export function emailMutationPayload(value: unknown): Record<string, unknown> {
	const input = recordValue(value, "email update payload");
	return zodParse(emailMutationSchema, input, "email update payload is invalid");
}

export function emailComposePayload(value: unknown): Record<string, unknown> {
	const input = recordValue(value, "email draft payload");
	const attachments = zodParse(
		z.array(nonEmptyTrimmedString.refine((p) => isAbsolute(p))).max(20).optional().default([]),
		input.attachments,
		"attachments must be at most 20 absolute paths",
	);
	return {
		accountId: requiredString(input.accountId, "accountId"),
		...(input.draftId === undefined ? {} : { draftId: requiredString(input.draftId, "draftId") }),
		to: emailAddressArray(input.to, "to", true),
		cc: emailAddressArray(input.cc, "cc"),
		bcc: emailAddressArray(input.bcc, "bcc"),
		replyTo: emailAddressArray(input.replyTo, "replyTo"),
		subject: requiredString(input.subject, "subject"),
		body: stringValue(input.body, "body"),
		...(input.bodyHtml === undefined ? {} : { bodyHtml: stringValue(input.bodyHtml, "bodyHtml") }),
		attachments,
		...(input.threadId === undefined ? {} : { threadId: requiredString(input.threadId, "threadId") }),
		...(input.messageId === undefined ? {} : { messageId: requiredString(input.messageId, "messageId") }),
	};
}

export async function assertPolicyModelAllowed(modelId: string): Promise<void> {
	const policy = await readPolicyConfig();
	const rules = policy.rules.filter((rule) => rule.type === "model-whitelist").sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
	const whitelist = rules[0]?.value;
	if (!Array.isArray(whitelist) || whitelist.length === 0) return;
	const shortId = modelId.split("/").pop() ?? modelId;
	if (!whitelist.includes(modelId) && !whitelist.includes(shortId)) {
		throw new Error(`Policy disallows model: ${modelId}`);
	}
}

export async function assertPolicySkillUploadAllowed(): Promise<void> {
	const policy = await readPolicyConfig();
	const rules = policy.rules.filter((rule) => rule.type === "skill-upload").sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
	if (rules[0]?.value === false) throw new Error("Policy disallows uploading skills");
}

export function writeAllowedRoot(root: string): string {
	const resolved = resolve(root);
	if (resolved === resolve(resolved, "..")) throw new Error("workspaceRoot cannot be the filesystem root");
	return resolved;
}

const providerIdSchema = z.string().trim().regex(/^[a-zA-Z0-9._-]{1,64}$/);
const modelIdSchema = z.string().trim().min(1).max(256).refine((id) => !/[\u0000\r\n]/.test(id));
const httpUrlSchema = z.url().refine((text) => {
	const protocol = new URL(text).protocol;
	return protocol === "http:" || protocol === "https:";
});

export function providerId(value: unknown, label = "provider id"): string {
	return zodParse(providerIdSchema, value, `${label} must be 1-64 chars of [a-zA-Z0-9._-]`);
}

export function modelId(value: unknown, label = "model id"): string {
	return zodParse(modelIdSchema, value, `${label} must be at most 256 characters`);
}

export function httpUrl(value: unknown, label: string): string {
	const text = requiredString(value, label);
	return zodParse(httpUrlSchema, text, `${label} must be a valid http(s) URL`);
}

const dialogFilterSchema = z.object({
	name: nonEmptyTrimmedString,
	extensions: z.array(nonEmptyTrimmedString).min(1),
});

function dialogFilters(value: unknown): Electron.FileFilter[] | undefined {
	if (value === undefined || value === null) return undefined;
	const filters = zodParse(z.array(dialogFilterSchema), value, "filters must be an array of valid filters");
	return filters.map((entry) => ({
		name: entry.name,
		extensions: entry.extensions.map((ext) => ext.replace(/^\.+/, "")),
	}));
}

export function openDialogOptions(value: unknown): Electron.OpenDialogOptions {
	const input = value === undefined || value === null ? {} : recordValue(value, "open dialog options");
	let properties = input.properties === undefined
		? []
		: optionalStringArray(input.properties, "properties") as Electron.OpenDialogOptions["properties"];
	const normalizedProperties = new Set(properties);
	if (input.directory === true) normalizedProperties.add("openDirectory");
	else normalizedProperties.add("openFile");
	if (input.multiple === true) normalizedProperties.add("multiSelections");
	if (input.canCreateDirectories === true) normalizedProperties.add("createDirectory");
	properties = [...normalizedProperties] as Electron.OpenDialogOptions["properties"];
	return {
		...(input.title === undefined ? {} : { title: requiredString(input.title, "title") }),
		...optionalProperty("defaultPath", dialogDefaultPath(input.defaultPath, "defaultPath")),
		...(input.buttonLabel === undefined ? {} : { buttonLabel: requiredString(input.buttonLabel, "buttonLabel") }),
		...(input.message === undefined ? {} : { message: requiredString(input.message, "message") }),
		...(properties === undefined ? {} : { properties }),
		...(input.filters === undefined ? {} : { filters: dialogFilters(input.filters) }),
	};
}

export function saveDialogOptions(value: unknown): Electron.SaveDialogOptions {
	const input = value === undefined || value === null ? {} : recordValue(value, "save dialog options");
	return {
		...(input.title === undefined ? {} : { title: requiredString(input.title, "title") }),
		...optionalProperty("defaultPath", dialogDefaultPath(input.defaultPath, "defaultPath")),
		...(input.buttonLabel === undefined ? {} : { buttonLabel: requiredString(input.buttonLabel, "buttonLabel") }),
		...(input.message === undefined ? {} : { message: requiredString(input.message, "message") }),
		...(input.filters === undefined ? {} : { filters: dialogFilters(input.filters) }),
	};
}

export function publicPermissionMode(value: unknown, label = "permission mode"): PublicPermissionMode {
		return enumValue(fromNinsorPermissionMode(value), label, permissionModes);
}

export function toNinsorPermissionMode(mode: PublicPermissionMode): PublicPermissionMode {
		return mode;
}

export function fromNinsorPermissionMode(mode: unknown): PublicPermissionMode {
		switch (mode) {
			case "agent":
			case "plan":
			case "debug":
			case "ask":
				return mode;
			case "default":
				return "ask";
			case "acceptEdits":
			case "dontAsk":
			case "bypassPermissions":
				return "agent";
			default:
				return "agent";
		}
}

export function optionalCwd(input: RecordValue, label = "cwd"): string | undefined {
		return input[label] === undefined || input[label] === null ? undefined : absolutePath(input[label], label);
}

export function resolvedCwd(input: RecordValue, fallback: () => string, label = "cwd"): string {
	return optionalCwd(input, label) ?? fallback();
}

export function memoryScope(value: unknown): "global" | "workspace" {
		return enumValue(value, "scope", ["global", "workspace"] as const);
}

const permissionRuleSchema = z.object({
	action: z.enum(["allow", "deny", "ask"]),
	tool: nonEmptyTrimmedString,
	pattern: z.string().optional(),
});

export function permissionRules(value: unknown): Array<{ action: "allow" | "deny" | "ask"; tool: string; pattern?: string }> {
	return zodParse(z.array(permissionRuleSchema), value, "permission rules must be a valid rule array");
}

export const APP_MAX_IMAGE_BYTES = 16 * 1024 * 1024;

export const APP_MAX_FILE_BYTES = 8 * 1024 * 1024;

const SUPPORTED_FILE_MIME = /^(application\/pdf|text\/(plain|markdown|csv|html|xml)|application\/(json|xml|yaml)|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation))$/i;

const promptImageSchema = z.object({
	type: z.literal("image").optional(),
	mediaType: z.string().trim().min(1).regex(/^image\/(png|jpe?g|webp|gif)$/i),
	data: nonEmptyTrimmedString.refine((d) => Math.floor((d.length * 3) / 4) <= APP_MAX_IMAGE_BYTES),
	name: nonEmptyTrimmedString.optional(),
});

const promptFileSchema = z.object({
	type: z.literal("file").optional(),
	mediaType: z.string().trim().min(1).regex(SUPPORTED_FILE_MIME),
	data: nonEmptyTrimmedString.refine((d) => Math.floor((d.length * 3) / 4) <= APP_MAX_FILE_BYTES),
	name: nonEmptyTrimmedString.optional(),
});

export function promptImagePart(
	input: RecordValue,
	label: string,
): { type: "image"; mediaType: string; data: string; name?: string } {
	const parsed = zodParse(promptImageSchema, input, `${label} must be a valid image attachment <= ${APP_MAX_IMAGE_BYTES} bytes`);
	return { type: "image", mediaType: parsed.mediaType, data: parsed.data, ...(parsed.name ? { name: parsed.name } : {}) };
}

export function promptFilePart(
	input: RecordValue,
	label: string,
): { type: "file"; mediaType: string; data: string; name?: string } {
	const parsed = zodParse(promptFileSchema, input, `${label} must be a supported file attachment <= ${APP_MAX_FILE_BYTES} bytes`);
	return { type: "file", mediaType: parsed.mediaType, data: parsed.data, ...(parsed.name ? { name: parsed.name } : {}) };
}

export function promptContentPart(
	input: RecordValue,
	label: string,
):
	| { type: "text"; text: string }
	| { type: "image"; mediaType: string; data: string; name?: string }
	| { type: "file"; mediaType: string; data: string; name?: string } {
	const type = enumValue(input.type, `${label}.type`, ["text", "image", "file"] as const);
	if (type === "text") return { type, text: requiredString(input.text, `${label}.text`) };
	if (type === "file") return promptFilePart(input, label);
	return promptImagePart(input, label);
}

export function promptContent(
	value: unknown,
	label = "content",
): Array<
	| { type: "text"; text: string }
	| { type: "image"; mediaType: string; data: string; name?: string }
	| { type: "file"; mediaType: string; data: string; name?: string }
> {
	if (!Array.isArray(value) || value.length === 0) throw new Error(`${label} must be a non-empty array`);
	return value.map((part, index) =>
		promptContentPart(recordValue(part, `${label}[${index}]`), `${label}[${index}]`),
	);
}

export function optionalPromptContent(
	value: unknown,
	label = "content",
):
	| Array<
			| { type: "text"; text: string }
			| { type: "image"; mediaType: string; data: string; name?: string }
			| { type: "file"; mediaType: string; data: string; name?: string }
	  >
	| undefined {
	if (value === undefined || value === null) return undefined;
	return promptContent(value, label);
}

export type AppThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh";

export function thinkingLevel(value: unknown, label = "thinking level"): AppThinkingLevel {
	return enumValue(value, label, ["off", "minimal", "low", "medium", "high", "xhigh"] as const);
}

export function optionalThinkingLevel(value: unknown, label = "thinking level"): AppThinkingLevel | undefined {
	if (value === undefined || value === null) return undefined;
	return thinkingLevel(value, label);
}
