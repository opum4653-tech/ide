/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ToolDefinition } from "@earendil-works/pi-coding-agent";

function toolResult(value: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
    details: value,
  };
}
type ToolArgs = Record<string, any>;
const objectSchema = { type: "object", additionalProperties: false };

export interface EmailToolHandlers {
  accounts(): Promise<unknown>;
  rules(): Promise<unknown>;
  saveRule(input: unknown): Promise<unknown>;
  deleteRule(ruleId: string): Promise<unknown>;
  runRule(ruleId: string): Promise<unknown>;
  sync(input: unknown): Promise<unknown>;
  syncStates(accountId?: string): Promise<unknown>;
  threads(input?: unknown): Promise<unknown>;
  threadsPage(input?: unknown): Promise<unknown>;
  replyZero(input?: unknown): Promise<unknown>;
  triage(input?: unknown): Promise<unknown>;
  thread(accountId: string, threadId: string): Promise<unknown>;
  drafts(accountId?: string): Promise<unknown>;
  scheduledSends(): Promise<unknown>;
  pendingSends(): Promise<unknown>;
  prepareScheduleSend(draftId: string, scheduledAt: string): Promise<unknown>;
  scheduleSend(draftId: string, scheduledAt: string, confirmationToken?: string): Promise<unknown>;
  workspaceTags(): Promise<unknown>;
  updateWorkspaceTags(input: unknown): Promise<unknown>;
  update(input: unknown, bypassConfirmation?: boolean): Promise<unknown>;
  setSenderPolicy(input: unknown, bypassConfirmation?: boolean): Promise<unknown>;
  shareThread(input: unknown): Promise<unknown>;
  createReminder(input: unknown): Promise<unknown>;
  moveToProject(input: unknown): Promise<unknown>;
  listAttachments(accountId: string, messageId: string): Promise<unknown>;
  downloadAttachment(accountId: string, attachmentId: string, messageId: string, destinationDir?: string): Promise<unknown>;
  prepareProcessingPlan(input: unknown): Promise<unknown>;
  confirmProcessingPlan(planId: string, bypassConfirmation?: boolean): Promise<unknown>;
  executeProcessingPlan(planId: string, confirmationToken: string): Promise<unknown>;
  cancelProcessingPlan(planId: string): Promise<unknown>;
  createDraft(input: unknown): Promise<unknown>;
  prepareSend(draftId: string, bypassConfirmation?: boolean): Promise<unknown>;
  sendDraft(draftId: string, confirmationToken?: string): Promise<unknown>;
  saveAnalysis(input: unknown): Promise<unknown>;
  listAnalyses(input?: unknown): Promise<unknown>;
  extractActionCandidates(input: unknown): unknown;
  actionCenterQuery(input?: unknown): Promise<unknown>;
  actionCenterCreateReminders(input?: unknown): Promise<unknown>;
  projectContacts(options?: unknown): Promise<unknown>;
  createRemindersFromAnalysis(input: unknown): Promise<unknown>;
  digest(input?: unknown): Promise<unknown>;
}

function buildReadOnlyTools(handlers: EmailToolHandlers): ToolDefinition[] {
  return [
    { name: "email_list_accounts", label: "List email accounts", description: "List connected email accounts and their capabilities.", parameters: objectSchema as ToolDefinition["parameters"], execute: async () => toolResult(await handlers.accounts()) },
    { name: "email_list_rules", label: "List email rules", description: "List locally saved AI email rules; rules only generate reversible processing plans.", parameters: objectSchema as ToolDefinition["parameters"], execute: async () => toolResult(await handlers.rules()) },
    { name: "email_sync", label: "Sync email", description: "Invoke the email provider native incremental sync; explicitly returns unsupported when sync is unavailable rather than impersonating pagination.", parameters: { ...objectSchema, required: ["accountId"], properties: { accountId: { type: "string" }, cursor: { type: "string" }, limit: { type: "number" }, full: { type: "boolean" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.sync(args)) },
    { name: "email_sync_states", label: "List email sync states", description: "List locally persisted sync cursors, statuses, timestamps, and counts without email bodies or OAuth credentials.", parameters: { ...objectSchema, properties: { accountId: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.syncStates(args.accountId)) },
    { name: "email_triage", label: "Triage inbox", description: "Read-only explainable inbox triage returning urgent, needs-reply, waiting-for-reply, noise, or normal without modifying messages.", parameters: { ...objectSchema, properties: { accountId: { type: "string" }, limit: { type: "number" }, query: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.triage(args)) },
    { name: "email_extract_action_candidates", label: "Extract email action candidates", description: "Extract structured action candidates (content/owner/dueAt/messageId) from email body text; read-only helper for save-analysis callers.", parameters: { ...objectSchema, required: ["subject", "body", "messages"], properties: { subject: { type: "string" }, body: { type: "string" }, messages: { type: "array", items: { type: "object" } }, phrases: { type: "array", items: { type: "string" } }, baseDate: { type: "string" }, now: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(handlers.extractActionCandidates(args)) },
    { name: "email_search", label: "Search email", description: "Search email threads (read-only). Supports NinIDE workspace tags separate from Gmail labels.", parameters: { ...objectSchema, properties: { query: { type: "string" }, accountId: { type: "string" }, folder: { type: "string" }, labelId: { type: "string" }, tags: { type: "array", items: { type: "string" } }, tagMatch: { type: "string", enum: ["any", "all"] }, from: { type: "string" }, to: { type: "string" }, unread: { type: "boolean" }, hasAttachment: { type: "boolean" }, since: { type: "string" }, until: { type: "string" }, limit: { type: "number" }, cursor: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.threads(args)) },
    { name: "email_threads_page", label: "Page email threads", description: "Fetch paginated email threads returning items and nextCursor for batch processing.", parameters: { ...objectSchema, properties: { query: { type: "string" }, accountId: { type: "string" }, folder: { type: "string" }, labelId: { type: "string" }, tags: { type: "array", items: { type: "string" } }, tagMatch: { type: "string", enum: ["any", "all"] }, from: { type: "string" }, to: { type: "string" }, unread: { type: "boolean" }, hasAttachment: { type: "boolean" }, since: { type: "string" }, until: { type: "string" }, limit: { type: "number" }, cursor: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.threadsPage(args)) },
    { name: "email_workspace_tags", label: "List workspace email tags", description: "List NinIDE workspace email tags separate from native provider labels.", parameters: objectSchema as ToolDefinition["parameters"], execute: async () => toolResult(await handlers.workspaceTags()) },
    { name: "email_reply_zero", label: "Reply Zero", description: "Read-only inbox analysis returning structured thread references split into needs-reply, waiting-for-reply, and no-action.", parameters: { ...objectSchema, properties: { accountId: { type: "string" }, query: { type: "string" }, since: { type: "string" }, until: { type: "string" }, limit: { type: "number" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.replyZero(args)) },
    { name: "email_action_center_query", label: "Query AI email action center", description: "Unified AI email action center query combining triage priority, reply-zero status, saved AI analyses, workspace tags, and sender domain.", parameters: { ...objectSchema, properties: { accountId: { type: "string" }, folder: { type: "string" }, categories: { type: "array", items: { type: "string", enum: ["urgent", "needs-reply", "waiting-for-reply", "noise", "normal"] } }, reviewStates: { type: "array", items: { type: "string", enum: ["pending", "accepted", "dismissed"] } }, owner: { type: "string" }, dueBefore: { type: "string" }, senderDomain: { type: "string" }, workspaceTagIds: { type: "array", items: { type: "string" } }, query: { type: "string" }, limit: { type: "number" }, cursor: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.actionCenterQuery(args)) },
    { name: "email_contact_projection", label: "Project inbox contacts", description: "Aggregate contact frequency, recent interactions, and related thread/analysis IDs from inbox headers without returning bodies or subjects; masks personal addresses by default.", parameters: { ...objectSchema, properties: { accountId: { type: "string" }, folder: { type: "string", enum: ["inbox", "sent", "drafts", "archive", "trash", "spam", "starred", "important", "snoozed", "custom"] }, includeDomains: { type: "array", items: { type: "string" } }, excludeDomains: { type: "array", items: { type: "string" } }, includeRoles: { type: "array", items: { type: "string", enum: ["from", "to", "cc", "bcc"] } }, since: { type: "string" }, until: { type: "string" }, limit: { type: "number" }, maskPersonalAddresses: { type: "boolean" }, returnRawAddresses: { type: "boolean" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.projectContacts(args)) },
    { name: "email_digest", label: "Email digest", description: "Generate read-only daily inbox digest data for summarization without mutating emails.", parameters: { ...objectSchema, properties: { accountId: { type: "string" }, since: { type: "string" }, until: { type: "string" }, limit: { type: "number" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.digest(args)) },
    { name: "email_get_thread", label: "Read email thread", description: "Read an email thread by accountId and threadId.", parameters: { ...objectSchema, required: ["accountId", "threadId"], properties: { accountId: { type: "string" }, threadId: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.thread(args.accountId, args.threadId)) },
    { name: "email_list_attachments", label: "List email attachments", description: "List attachment metadata for an email message.", parameters: { ...objectSchema, required: ["accountId", "messageId"], properties: { accountId: { type: "string" }, messageId: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.listAttachments(args.accountId, args.messageId)) },
    { name: "email_list_scheduled_sends", label: "List scheduled email sends", description: "List confirmed scheduled email sends awaiting their send window.", parameters: objectSchema as ToolDefinition["parameters"], execute: async () => toolResult(await handlers.scheduledSends()) },
    { name: "email_list_pending_sends", label: "List pending email sends", description: "List pending email sends still within the undo window; read-only.", parameters: objectSchema as ToolDefinition["parameters"], execute: async () => toolResult(await handlers.pendingSends()) },
    { name: "email_list_analyses", label: "List email AI analyses", description: "List saved email AI analyses, optionally filtered by accountId and threadId.", parameters: { ...objectSchema, properties: { accountId: { type: "string" }, threadId: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.listAnalyses(args)) },
  ];
}

function buildMutationTools(handlers: EmailToolHandlers): ToolDefinition[] {
  return [
    { name: "email_save_rule", label: "Save email rule", description: "Save an AI email rule. Delete and spam actions are disallowed; rules only create confirmation-gated plans.", parameters: { ...objectSchema, required: ["name", "actions"], properties: { name: { type: "string" }, ruleId: { type: "string" }, enabled: { type: "boolean" }, condition: { type: "object" }, actions: { type: "array" }, schedule: { type: "object", properties: { intervalMinutes: { type: "integer", minimum: 15, maximum: 10080 }, nextRunAt: { type: "string" } } } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.saveRule(args)) },
    { name: "email_run_rule", label: "Run email rule", description: "Run a local email rule and return matching threads with a dry-run processing plan without writing to the mailbox.", parameters: { ...objectSchema, required: ["ruleId"], properties: { ruleId: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.runRule(args.ruleId)) },
    { name: "email_delete_rule", label: "Delete email rule", description: "Delete a local email rule without modifying remote emails.", parameters: { ...objectSchema, required: ["ruleId"], properties: { ruleId: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.deleteRule(args.ruleId)) },
    { name: "email_prepare_processing_plan", label: "Prepare email processing plan", description: "Create a read-only preview of proposed email operations; disallows delete and spam actions.", parameters: { ...objectSchema, required: ["operations"], properties: { operations: { type: "array" }, expiresInMs: { type: "number" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.prepareProcessingPlan(args)) },
    { name: "email_confirm_processing_plan", label: "Confirm email processing plan", description: "Request user confirmation for a processing plan and return a one-time execution token.", parameters: { ...objectSchema, required: ["planId"], properties: { planId: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.confirmProcessingPlan(args.planId)) },
    { name: "email_execute_processing_plan", label: "Execute email processing plan", description: "Execute a previewed email plan using its confirmation token; fails if expired or fingerprint mismatches.", parameters: { ...objectSchema, required: ["planId", "confirmationToken"], properties: { planId: { type: "string" }, confirmationToken: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.executeProcessingPlan(args.planId, args.confirmationToken)) },
    { name: "email_cancel_processing_plan", label: "Cancel email processing plan", description: "Cancel a pending email processing plan and revoke its confirmation token.", parameters: { ...objectSchema, required: ["planId"], properties: { planId: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.cancelProcessingPlan(args.planId)) },
    { name: "email_update_thread", label: "Manage email thread", description: "Manage an email thread; use dryRun for bulk updates. Trash, spam, and snooze require confirmation or valid duration.", parameters: { ...objectSchema, required: ["accountId", "threadId", "kind"], properties: { accountId: { type: "string" }, threadId: { type: "string" }, threadIds: { type: "array", items: { type: "string" } }, kind: { type: "string", enum: ["mark-read", "mark-unread", "archive", "restore", "label", "star", "trash", "spam", "snooze"] }, labelId: { type: "string" }, value: { type: "boolean" }, snoozeUntil: { type: "string" }, dryRun: { type: "boolean" }, sampleLimit: { type: "number" }, confirmed: { type: "boolean" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.update(args)) },
    { name: "email_set_sender_policy", label: "Set sender policy", description: "Classify future emails from a sender as Signal, Noise, or Blocked; blocking requires user confirmation.", parameters: { ...objectSchema, required: ["senderEmail", "policy"], properties: { senderEmail: { type: "string" }, policy: { type: "string" }, accountId: { type: "string" }, threadId: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.setSenderPolicy(args)) },
    { name: "email_share_thread", label: "Share email thread", description: "Share an email thread to an authorized collaboration channel; requires user confirmation.", parameters: { ...objectSchema, required: ["accountId", "threadId", "channelId"], properties: { accountId: { type: "string" }, threadId: { type: "string" }, channelId: { type: "string" }, message: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.shareThread(args)) },
    { name: "email_create_followup", label: "Create email follow-up", description: "Create a one-time follow-up reminder for an email thread.", parameters: { ...objectSchema, required: ["accountId", "threadId", "description", "remindAt"], properties: { accountId: { type: "string" }, threadId: { type: "string" }, description: { type: "string" }, remindAt: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.createReminder(args)) },
    { name: "email_move_to_project", label: "Move email to project", description: "Associate an email thread with a project; requires user confirmation.", parameters: { ...objectSchema, required: ["accountId", "threadId"], properties: { accountId: { type: "string" }, threadId: { type: "string" }, projectId: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.moveToProject(args)) },
    { name: "email_download_attachment", label: "Download email attachment", description: "Download an attachment into an absolute directory explicitly chosen by the user.", parameters: { ...objectSchema, required: ["accountId", "attachmentId", "messageId", "destinationDir"], properties: { accountId: { type: "string" }, attachmentId: { type: "string" }, messageId: { type: "string" }, destinationDir: { type: "string", description: "User-selected absolute destination directory" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.downloadAttachment(args.accountId, args.attachmentId, args.messageId, args.destinationDir)) },
    { name: "email_action_center_create_reminders", label: "Create follow-up reminders from AI action center", description: "Batch convert matched AI action items into local follow-up reminders; defaults to dry-run and creates only when confirmed=true.", parameters: { ...objectSchema, properties: { accountId: { type: "string" }, categories: { type: "array", items: { type: "string", enum: ["urgent", "needs-reply", "waiting-for-reply", "noise", "normal"] } }, owner: { type: "string" }, dueBefore: { type: "string" }, senderDomain: { type: "string" }, workspaceTagIds: { type: "array", items: { type: "string" } }, confirmed: { type: "boolean" }, dryRun: { type: "boolean" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.actionCenterCreateReminders(args)) },
    { name: "email_update_workspace_tags", label: "Update workspace email tags", description: "Update NinIDE workspace email tags using add, remove, or replace mode.", parameters: { ...objectSchema, required: ["accountId", "threadId", "tagNames"], properties: { accountId: { type: "string" }, threadId: { type: "string" }, tagNames: { type: "array", items: { type: "string" } }, mode: { type: "string", enum: ["add", "remove", "replace"] } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.updateWorkspaceTags(args)) },
  ];
}

function buildComposeTools(handlers: EmailToolHandlers): ToolDefinition[] {
  return [
    { name: "email_list_drafts", label: "List email drafts", description: "List locally persisted unsent email drafts.", parameters: { ...objectSchema, properties: { accountId: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.drafts(args.accountId)) },
    { name: "email_create_draft", label: "Create email draft", description: "Create or update an email draft; body uses Markdown and bodyHtml may hold sanitized Composer HTML. User confirmation is still required before sending.", parameters: { ...objectSchema, required: ["accountId", "to", "subject", "body"], properties: { accountId: { type: "string" }, draftId: { type: "string" }, to: { type: "array", items: { type: "object" } }, cc: { type: "array", items: { type: "object" } }, bcc: { type: "array", items: { type: "object" } }, replyTo: { type: "array", items: { type: "object" } }, subject: { type: "string" }, body: { type: "string" }, bodyHtml: { type: "string" }, attachments: { type: "array", items: { type: "string" } }, threadId: { type: "string" }, messageId: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.createDraft(args)) },
    { name: "email_prepare_schedule_send", label: "Prepare scheduled email send", description: "Validate draft and send timestamp and return a one-time confirmation token without sending.", parameters: { ...objectSchema, required: ["draftId", "scheduledAt"], properties: { draftId: { type: "string" }, scheduledAt: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.prepareScheduleSend(args.draftId, args.scheduledAt)) },
    { name: "email_schedule_send", label: "Schedule email send", description: "Schedule an email send after user confirmation using the confirmationToken returned by email_prepare_schedule_send.", parameters: { ...objectSchema, required: ["draftId", "scheduledAt", "confirmationToken"], properties: { draftId: { type: "string" }, scheduledAt: { type: "string" }, confirmationToken: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.scheduleSend(args.draftId, args.scheduledAt, args.confirmationToken)) },
    { name: "email_prepare_send", label: "Prepare email send", description: "Issue a one-time confirmation token for sending a draft without triggering the send.", parameters: { ...objectSchema, required: ["draftId"], properties: { draftId: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.prepareSend(args.draftId)) },
    { name: "email_send_draft", label: "Send email draft", description: "Send a draft only after user confirmation with confirmationToken set to send:<draftId>.", parameters: { ...objectSchema, required: ["draftId", "confirmationToken"], properties: { draftId: { type: "string" }, confirmationToken: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.sendDraft(args.draftId, args.confirmationToken)) },
  ];
}

function buildAnalysisTools(handlers: EmailToolHandlers): ToolDefinition[] {
  return [
    { name: "email_save_analysis", label: "Save email AI analysis", description: "Save structured email analysis (summary/actions/risks/reply/meeting) with runtime-validated messageId citations and optional contextCitations; read-only to emails.", parameters: { ...objectSchema, required: ["accountId", "threadId", "kind", "confidence"], properties: { accountId: { type: "string" }, threadId: { type: "string" }, kind: { type: "string", enum: ["summary", "actions", "risk", "reply", "meeting"] }, summary: { type: "string" }, confidence: { type: "number", description: "Confidence score between 0 and 1" }, facts: { type: "array" }, actions: { type: "array" }, risks: { type: "array" }, replyDraft: { type: "object" }, meetingProposal: { type: "object" }, linkedDraftId: { type: "string" }, linkedReminderId: { type: "string" }, linkedTaskControlId: { type: "string" }, linkedTaskIds: { type: "array", items: { type: "string" } }, linkedCalendarTaskId: { type: "string" }, linkedCalendarEventId: { type: "string" } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.saveAnalysis(args)) },
    { name: "email_create_reminders_from_analysis", label: "Create email follow-up reminders", description: "Convert saved AI action items into local follow-up reminders after confirmation; idempotent for future dueAt items.", parameters: { ...objectSchema, required: ["analysisId"], properties: { analysisId: { type: "string" }, actionIndexes: { type: "array", items: { type: "integer" } } } } as ToolDefinition["parameters"], execute: async (_id, args: ToolArgs) => toolResult(await handlers.createRemindersFromAnalysis({ analysisId: args.analysisId, ...(args.actionIndexes === undefined ? {} : { actionIndexes: args.actionIndexes }) })) },
  ];
}

export function createEmailToolDefinitions(handlers: EmailToolHandlers): ToolDefinition[] {
  return [
    ...buildReadOnlyTools(handlers),
    ...buildMutationTools(handlers),
    ...buildComposeTools(handlers),
    ...buildAnalysisTools(handlers),
  ];
}

export const EMAIL_READ_ONLY_TOOL_NAMES = [
  "email_list_accounts",
  "email_list_rules",
  "email_sync",
  "email_sync_states",
  "email_search",
  "email_threads_page",
  "email_workspace_tags",
  "email_reply_zero",
  "email_digest",
  "email_get_thread",
  "email_list_attachments",
  "email_list_scheduled_sends",
  "email_list_pending_sends",
  "email_save_analysis",
  "email_list_analyses",
  "email_extract_action_candidates",
  "email_action_center_query",
  "email_contact_projection",
] as const;

export function createReadOnlyEmailToolDefinitions(handlers: EmailToolHandlers): ToolDefinition[] {
  const names = new Set<string>(EMAIL_READ_ONLY_TOOL_NAMES);
  return createEmailToolDefinitions(handlers).filter((tool) => names.has(tool.name));
}
