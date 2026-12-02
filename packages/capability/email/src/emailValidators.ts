/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";

import { EmailError } from "./emailError";
import type {
  EmailAnalysisAction,
  EmailAnalysisCitation,
  EmailAnalysisContextCitation,
  EmailAnalysisFact,
  EmailAnalysisMeetingProposal,
  EmailAnalysisReplyDraft,
  EmailDraft,
  EmailMessage,
  EmailProcessingPlanOperation,
} from "./index";

const CITATION_LIMIT = 20;
const CITATION_MESSAGE_ID_MAX = 320;
const CITATION_FROM_MAX = 320;
const CITATION_DATE_MAX = 80;
const CITATION_QUOTE_MAX = 500;

const CONTEXT_SOURCE_ID_MAX = 500;
const CONTEXT_SOURCE_TITLE_MAX = 500;
const CONTEXT_SOURCE_PATH_MAX = 2000;
const CONTEXT_QUOTE_MAX = 1000;

const FACT_STATEMENT_MAX = 2000;
const ACTION_CONTENT_MAX = 2000;
const ACTION_OWNER_MAX = 320;
const ACTION_DUE_MAX = 80;

const REPLY_SUBJECT_MAX = 998;
const REPLY_BODY_MAX = 20000;
const MEETING_TITLE_MAX = 500;
const MEETING_LOCATION_MAX = 1000;
const MEETING_DESCRIPTION_MAX = 4000;
const MEETING_TIMEZONE_MAX = 80;

function trim(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  return value.slice(0, max);
}

function trimNonEmpty(value: unknown, max: number): string | undefined {
  const t = trim(value, max);
  return t && t.trim() ? t.trim() : undefined;
}

const EMAIL_ADDRESS_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function addresses(value: unknown): Array<{ name?: string; address: string }> {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 50).map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new EmailError("invalid_input", "AI meeting attendee must be an object");
    }
    const item = entry as Record<string, unknown>;
    if (typeof item.address !== "string" || !item.address.trim()) {
      throw new EmailError("invalid_input", "AI meeting attendee must include address");
    }
    const address = item.address.trim();
    if (!EMAIL_ADDRESS_REGEX.test(address)) {
      throw new EmailError("invalid_input", "invalid email address");
    }
    return {
      address,
      ...(typeof item.name === "string" && item.name.trim() ? { name: item.name.trim() } : {}),
    };
  });
}

export function analysisCitations(value: unknown): EmailAnalysisCitation[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, CITATION_LIMIT).map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new EmailError("invalid_input", "AI analysis citation must be an object");
    }
    const item = entry as Record<string, unknown>;
    if (typeof item.messageId !== "string" || !item.messageId.trim()) {
      throw new EmailError("invalid_input", "AI analysis citation must include messageId");
    }
    const from = trim(item.from, CITATION_FROM_MAX);
    const date = trim(item.date, CITATION_DATE_MAX);
    const quote = trim(item.quote, CITATION_QUOTE_MAX);
    return {
      messageId: item.messageId.trim().slice(0, CITATION_MESSAGE_ID_MAX),
      ...(from ? { from } : {}),
      ...(date ? { date } : {}),
      ...(quote ? { quote } : {}),
    };
  });
}

export function analysisContextCitations(value: unknown): EmailAnalysisContextCitation[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, CITATION_LIMIT).map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new EmailError("invalid_input", "AI knowledge base citation must be an object");
    }
    const item = entry as Record<string, unknown>;
    if (typeof item.sourceId !== "string" || !item.sourceId.trim()) {
      throw new EmailError("invalid_input", "AI knowledge base citation must include sourceId");
    }
    const quote = trim(item.quote, CONTEXT_QUOTE_MAX);
    const sourcePath = trim(item.sourcePath, CONTEXT_SOURCE_PATH_MAX);
    const sourceTitle = trim(item.sourceTitle, CONTEXT_SOURCE_TITLE_MAX);
    return {
      sourceId: item.sourceId.trim().slice(0, CONTEXT_SOURCE_ID_MAX),
      ...(sourceTitle ? { sourceTitle } : {}),
      ...(sourcePath ? { sourcePath } : {}),
      ...(quote ? { quote } : {}),
    };
  });
}

export function analysisFacts(value: unknown): EmailAnalysisFact[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 50).map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new EmailError("invalid_input", "AI fact must be an object");
    }
    const item = entry as Record<string, unknown>;
    if (typeof item.statement !== "string" || !item.statement.trim()) {
      throw new EmailError("invalid_input", "AI fact must include statement");
    }
    const contextCitations = analysisContextCitations(item.contextCitations);
    return {
      statement: item.statement.trim().slice(0, FACT_STATEMENT_MAX),
      citations: analysisCitations(item.citations),
      ...(contextCitations.length ? { contextCitations } : {}),
    };
  });
}

export function analysisActions(value: unknown): EmailAnalysisAction[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 50).map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new EmailError("invalid_input", "AI action item must be an object");
    }
    const item = entry as Record<string, unknown>;
    if (typeof item.content !== "string" || !item.content.trim()) {
      throw new EmailError("invalid_input", "AI action item must include content");
    }
    const contextCitations = analysisContextCitations(item.contextCitations);
    const owner = trim(item.owner, ACTION_OWNER_MAX);
    const dueAt = trim(item.dueAt, ACTION_DUE_MAX);
    return {
      content: item.content.trim().slice(0, ACTION_CONTENT_MAX),
      ...(owner ? { owner } : {}),
      ...(dueAt ? { dueAt } : {}),
      citations: analysisCitations(item.citations),
      ...(contextCitations.length ? { contextCitations } : {}),
    };
  });
}

export function analysisReplyDraft(value: unknown): EmailAnalysisReplyDraft | undefined {
  if (value === undefined || value === null) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new EmailError("invalid_input", "AI reply draft must be an object");
  }
  const item = value as Record<string, unknown>;
  if (typeof item.subject !== "string" || typeof item.body !== "string") {
    throw new EmailError("invalid_input", "AI reply draft must include subject and body");
  }
  const tone = item.tone === "neutral" || item.tone === "warm" || item.tone === "formal" ? item.tone : undefined;
  const contextCitations = analysisContextCitations(item.contextCitations);
  return {
    subject: item.subject.slice(0, REPLY_SUBJECT_MAX),
    body: item.body.slice(0, REPLY_BODY_MAX),
    ...(tone ? { tone } : {}),
    citations: analysisCitations(item.citations),
    ...(contextCitations.length ? { contextCitations } : {}),
  };
}

export function analysisMeetingProposal(value: unknown): EmailAnalysisMeetingProposal | undefined {
  if (value === undefined || value === null) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new EmailError("invalid_input", "AI meeting proposal must be an object");
  }
  const item = value as Record<string, unknown>;
  if (typeof item.title !== "string" || !item.title.trim() || typeof item.start !== "string" || typeof item.end !== "string") {
    throw new EmailError("invalid_input", "AI meeting proposal must include title, start, and end");
  }
  const start = Date.parse(item.start);
  const end = Date.parse(item.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    throw new EmailError("invalid_input", "AI meeting proposal time range is invalid");
  }
  const meetingUrlRaw = typeof item.meetingUrl === "string" && item.meetingUrl.trim() ? item.meetingUrl.trim() : undefined;
  if (meetingUrlRaw) {
    try {
      const parsed = new URL(meetingUrlRaw);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error("unsupported");
      }
    } catch {
      throw new EmailError("invalid_input", "Meeting link must be an http(s) URL");
    }
  }
  const timeZone = trimNonEmpty(item.timeZone, MEETING_TIMEZONE_MAX);
  const location = trimNonEmpty(item.location, MEETING_LOCATION_MAX);
  const description = trimNonEmpty(item.description, MEETING_DESCRIPTION_MAX);
  return {
    title: item.title.trim().slice(0, MEETING_TITLE_MAX),
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
    ...(timeZone ? { timeZone } : {}),
    ...(location ? { location } : {}),
    ...(meetingUrlRaw ? { meetingUrl: meetingUrlRaw } : {}),
    attendees: addresses(item.attendees ?? []),
    ...(description ? { description } : {}),
    citations: analysisCitations(item.citations),
  };
}

export function analysisContextCitationEntries(
  facts: EmailAnalysisFact[],
  actions: EmailAnalysisAction[],
  risks: EmailAnalysisFact[],
  replyDraft?: EmailAnalysisReplyDraft,
): EmailAnalysisContextCitation[] {
  return [
    ...facts.flatMap((item) => item.contextCitations ?? []),
    ...actions.flatMap((item) => item.contextCitations ?? []),
    ...risks.flatMap((item) => item.contextCitations ?? []),
    ...(replyDraft?.contextCitations ?? []),
  ];
}

export function analysisCitationIds(
  facts: EmailAnalysisFact[],
  actions: EmailAnalysisAction[],
  risks: EmailAnalysisFact[],
  replyDraft?: EmailAnalysisReplyDraft,
): string[] {
  return [
    ...new Set([
      ...facts.flatMap((item) => item.citations.map((citation) => citation.messageId)),
      ...actions.flatMap((item) => item.citations.map((citation) => citation.messageId)),
      ...risks.flatMap((item) => item.citations.map((citation) => citation.messageId)),
      ...(replyDraft ? replyDraft.citations.map((citation) => citation.messageId) : []),
    ]),
  ];
}

export function searchableMessageText(message: EmailMessage): string {
  const htmlText = message.html?.replace(/<[^>]+>/g, " ") ?? "";
  return [message.text ?? "", htmlText].join(" ").replace(/\s+/g, " ").trim().toLocaleLowerCase();
}

export function citationQuoteMatches(message: EmailMessage, quote: string): boolean {
  const normalizedQuote = quote.replace(/\s+/g, " ").trim().toLocaleLowerCase();
  return Boolean(normalizedQuote) && searchableMessageText(message).includes(normalizedQuote);
}

export function draftFingerprint(draft: EmailDraft): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        accountId: draft.accountId,
        threadId: draft.threadId,
        messageId: draft.messageId,
        to: draft.to,
        cc: draft.cc,
        bcc: draft.bcc,
        replyTo: draft.replyTo,
        subject: draft.subject,
        body: draft.body,
        bodyHtml: draft.bodyHtml,
        attachments: draft.attachments,
      }),
    )
    .digest("hex");
}

export function processingPlanFingerprint(operations: EmailProcessingPlanOperation[]): string {
  return createHash("sha256").update(JSON.stringify(operations)).digest("hex");
}
