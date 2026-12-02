/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ConnectorCatalogItem } from "@ninide/shared-types";

export const CONNECTOR_LIST: ConnectorCatalogItem[] = [
  { id: "tongdaxin", name: "Tongdaxin", color: "#e5484d",
    desc: "Query global equities market data, stock screeners, research reports, disclosures, and macro briefs via Tongdaxin MCP. Supports fundamental comparison and intelligent stock screening." },
  { id: "zxg", name: "Tencent Portfolio", color: "#e11d48",
    desc: "Connect to Tencent Portfolio for millisecond-level quotes and capital flows; analyze watchlists, set price alerts, and track simulated trades in natural language." },
  { id: "qq-mail", name: "QQ Mail", color: "#ffba00",
    desc: "Send, receive, search, and organize QQ Mail. Read thread contents, summarize email threads, and manage folders using natural language." },
  { id: "gmail", name: "Gmail / Google Workspace", color: "#ea4335",
    desc: "Connect Gmail or Google Workspace for unified inbox, thread search, labels, drafts, attachments, and safe sending via an authorized Gmail MCP or API connector." },
  { id: "outlook", name: "Outlook / Microsoft 365", color: "#0078d4",
    desc: "Connect Outlook or Microsoft 365 for mail, folders, attachments, and calendar/task workflows via an authorized Microsoft Graph MCP or connector." },
  { id: "imap-smtp", name: "IMAP / SMTP Mail", color: "#64748b",
    desc: "Compatible with enterprise custom domains, 163, 126, Yahoo, Fastmail, and standard mailboxes. Credentials are stored by the connector in the OS keychain; NinIDE never stores plaintext passwords." },
  { id: "ima-kb", name: "ima Knowledge Base", color: "#7c5cff",
    desc: "Reference knowledge base documents and files, and browse knowledge base details." },
  { id: "lexiang", name: "Lexiang Knowledge Base", color: "#2f80ed",
    desc: "Search, create, and manage documents in Lexiang Knowledge Base. Supports Markdown import, tag organization, and tracking team document updates." },
  { id: "tencent-docs", name: "Tencent Docs", color: "#2f80ed",
    desc: "Create, edit, and collaborate on Tencent Docs. Manage online spreadsheets, documents, and slides in natural language for lookups, data cleanup, and teamwork." },
  { id: "tencent-meet", name: "Tencent Meeting", color: "#006eff",
    desc: "Create, query, and manage Tencent Meetings via CLI. Start instant meetings, inspect schedules, and manage participants." },
  { id: "wecom", name: "WeCom", color: "#2f80ed",
    desc: "Organizations with 10 or fewer seats support messaging, docs, calendar, meetings, and tasks via MCP; organizations above 10 seats support creating and reading docs and smart sheets." },
  { id: "feishu", name: "Feishu / Lark", color: "#3370ff",
    desc: "Manage Feishu/Lark suite capabilities via CLI: IM, mail, calendar, cloud docs, spreadsheets, Base tables, slides, boards, wiki, drive, minutes, meetings, tasks, approvals, attendance, directory, and OKRs." },
  { id: "dingtalk", name: "DingTalk", color: "#1677ff",
    desc: "Manage DingTalk suite capabilities via CLI: AI tables, attendance, calendar, group bots, directory, docs, DING messages, drive, AI minutes, mail, OA approvals, logs, and to-dos." },
  { id: "tencent-survey", name: "Tencent Survey", color: "#2f80ed",
    desc: "Create, manage, and analyze surveys. Quickly draft questionnaires, inspect responses, and configure skip logic in natural language." },
  { id: "tapd", name: "TAPD", color: "#2f9e44",
    desc: "Manage requirements, defects, tasks, and sprints. Track project progress, break down stories, update workflows, and log hours across the full R&D lifecycle." },
  { id: "cnb", name: "CNB", color: "#fa541c",
    desc: "Manage CNB repositories, issues, PRs, CI pipelines, and artifact registries using natural language." },
  { id: "weiyun", name: "Tencent Weiyun", color: "#1296db",
    desc: "View, download, delete, and upload files in Tencent Weiyun, and generate share links." },
  { id: "fubangshou", name: "Fubangshou", color: "#0ea5e9",
    desc: "Fubangshou human-AI collaboration connector for identity lookup, scenario bundle queries, usage tracking, bundle status verification, and handoff workflows." },
  { id: "wps", name: "WPS Cloud Docs", color: "#2f80ed",
    desc: "Create, search, and manage WPS Cloud Docs across Word, Excel, PDF, PPT, smart sheets, and multi-dimensional tables, with reading, editing, sharing, folder organization, and knowledge space operations." },
];
