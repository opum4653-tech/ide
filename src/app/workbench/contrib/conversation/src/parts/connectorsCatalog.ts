/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ConnectorCatalogItem } from "@app/shared-types";

const BRAND_COLOR = "var(--wb-brand)";

export const CONNECTOR_LIST: ConnectorCatalogItem[] = [
  { id: "tongdaxin", name: "Tongdaxin", color: BRAND_COLOR,
    desc: "Query global equities market data, stock screeners, research reports, disclosures, and macro briefs via Tongdaxin MCP. Supports fundamental comparison and intelligent stock screening." },
  { id: "zxg", name: "Tencent Portfolio", color: BRAND_COLOR,
    desc: "Connect to Tencent Portfolio for millisecond-level quotes and capital flows; analyze watchlists, set price alerts, and track simulated trades in natural language." },
  { id: "qq-mail", name: "QQ Mail", color: BRAND_COLOR,
    desc: "Send, receive, search, and organize QQ Mail. Read thread contents, summarize email threads, and manage folders using natural language." },
  { id: "gmail", name: "Gmail / Google Workspace", color: BRAND_COLOR,
    desc: "Connect Gmail or Google Workspace for unified inbox, thread search, labels, drafts, attachments, and safe sending via an authorized Gmail MCP or API connector." },
  { id: "outlook", name: "Outlook / Microsoft 365", color: BRAND_COLOR,
    desc: "Connect Outlook or Microsoft 365 for mail, folders, attachments, and calendar/task workflows via an authorized Microsoft Graph MCP or connector." },
  { id: "imap-smtp", name: "IMAP / SMTP Mail", color: BRAND_COLOR,
    desc: "Compatible with enterprise custom domains, 163, 126, Yahoo, Fastmail, and standard mailboxes. Credentials are stored by the connector in the OS keychain; App never stores plaintext passwords." },
  { id: "ima-kb", name: "ima Knowledge Base", color: BRAND_COLOR,
    desc: "Reference knowledge base documents and files, and browse knowledge base details." },
  { id: "lexiang", name: "Lexiang Knowledge Base", color: BRAND_COLOR,
    desc: "Search, create, and manage documents in Lexiang Knowledge Base. Supports Markdown import, tag organization, and tracking team document updates." },
];
