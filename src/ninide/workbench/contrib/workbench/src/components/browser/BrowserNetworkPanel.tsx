/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  Braces,
  Code2,
  Download,
  FileCode2,
  FileText,
  Layers,
  ListChecks,
  Terminal,
  X,
} from "lucide-react";
import { Tooltip } from "@ninide/ui-primitives";
import {
  browserRpc,
  type BrowserNetworkLogEntry,
  type BrowserResponseBodyResult,
} from "../../controller/browserController";
import { buildClientHarJson, buildCurlSnippet, buildFetchSnippet } from "../../controller/browserFormatters";

interface BrowserNetworkPanelProps {
  tabId: string;
  pageUrl: string;
  entries: readonly BrowserNetworkLogEntry[];
}

const FILTER_KINDS = {
  all: { label: "All requests", Icon: Layers },
  xhr: { label: "Fetch / XHR", Icon: ArrowLeftRight },
  doc: { label: "Documents", Icon: FileText },
  asset: { label: "Scripts, CSS & Images", Icon: FileCode2 },
  failed: { label: "Failed requests", Icon: AlertTriangle },
} as const;

export function BrowserNetworkPanel({ tabId, pageUrl, entries }: BrowserNetworkPanelProps) {
  const [filterKind, setFilterKind] = useState<"all" | "xhr" | "doc" | "asset" | "failed">("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<"headers" | "response">("response");
  const [bodyResult, setBodyResult] = useState<BrowserResponseBodyResult | null>(null);
  const [bodyError, setBodyError] = useState<string>("");
  const [loadingBody, setLoadingBody] = useState(false);

  const visible = entries.filter((req) => {
    const rt = (req.resourceType ?? "").toLowerCase();
    const failed = Boolean(req.failedReason) || (typeof req.status === "number" && req.status >= 400);
    if (filterKind === "failed" && !failed) return false;
    if (filterKind === "xhr" && rt !== "xhr" && rt !== "fetch") return false;
    if (filterKind === "doc" && rt !== "document") return false;
    if (filterKind === "asset" && rt !== "stylesheet" && rt !== "script" && rt !== "image" && rt !== "font") return false;
    if (query.trim() && !req.url.toLowerCase().includes(query.trim().toLowerCase())) return false;
    return true;
  });

  const selected = entries.find((e) => e.requestId === selectedId) ?? null;

  const openDetails = (req: BrowserNetworkLogEntry) => {
    setSelectedId(req.requestId);
    setBodyResult(null);
    setBodyError("");
    if (!req.failedReason) {
      setLoadingBody(true);
      void browserRpc
        .getResponseBody(req.requestId, tabId)
        .then((res) => setBodyResult(res))
        .catch((err) => setBodyError(err instanceof Error ? err.message : "Response body unavailable"))
        .finally(() => setLoadingBody(false));
    }
  };

  const handleExportHar = () => {
    const json = buildClientHarJson(pageUrl, entries);
    const blob = new Blob([json], { type: "application/json" });
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = `ninide-network-${Date.now()}.har`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  };

  const formattedBody = (() => {
    if (!bodyResult?.body) return "";
    if (!bodyResult.base64Encoded && (bodyResult.mimeType?.includes("json") || bodyResult.body.trim().startsWith("{") || bodyResult.body.trim().startsWith("["))) {
      try {
        return JSON.stringify(JSON.parse(bodyResult.body), null, 2);
      } catch {
        return bodyResult.body;
      }
    }
    return bodyResult.body;
  })();

  return (
    <div className="browser-dev-panel">
      <div className="browser-dev-panel__toolbar">
        {(["all", "xhr", "doc", "asset", "failed"] as const).map((kind) => {
          const { label, Icon } = FILTER_KINDS[kind];
          return (
            <Tooltip key={kind} content={label} side="top">
              <button
                type="button"
                className={`browser-icon-btn${filterKind === kind ? " browser-icon-btn--active" : ""}`}
                aria-label={label}
                onClick={() => setFilterKind(kind)}
              >
                <Icon size={12} />
              </button>
            </Tooltip>
          );
        })}

        <input
          type="text"
          className="browser-dev-panel__input"
          placeholder="Filter URL..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        <Tooltip content="Export HAR 1.2 archive" side="top">
          <button
            type="button"
            className="browser-icon-btn"
            aria-label="Export HAR"
            disabled={entries.length === 0}
            onClick={handleExportHar}
          >
            <Download size={12} />
          </button>
        </Tooltip>
      </div>

      <div className="browser-network-split">
        <div className="browser-dev-panel__scroll">
          {visible.length === 0 ? (
            <div className="browser-preview__console-empty">No network requests match filter.</div>
          ) : (
            visible.slice(-120).map((req) => {
              const isErr = Boolean(req.failedReason) || (typeof req.status === "number" && req.status >= 400);
              const active = req.requestId === selectedId;
              return (
                <button
                  key={req.requestId}
                  type="button"
                  className={`browser-network-row${isErr ? " browser-preview__console-row--error" : ""}${active ? " browser-network-row--selected" : ""}`}
                  onClick={() => openDetails(req)}
                >
                  <span className="browser-network-row__status">{req.method} {req.status ?? (req.failedReason ? "ERR" : "...")}</span>
                  <span className="browser-network-row__url">{req.url}</span>
                  <span className="browser-network-row__time">{typeof req.durationMs === "number" ? `${req.durationMs}ms` : ""}</span>
                </button>
              );
            })
          )}
        </div>

        {selected && (
          <div className="browser-network-detail">
            <div className="browser-network-detail__head">
              <div className="browser-network-detail__tabs">
                <Tooltip content="Response body" side="top">
                  <button
                    type="button"
                    className={`browser-icon-btn${detailTab === "response" ? " browser-icon-btn--active" : ""}`}
                    aria-label="Response body"
                    onClick={() => setDetailTab("response")}
                  >
                    <Braces size={12} />
                  </button>
                </Tooltip>
                <Tooltip content="Request & response headers" side="top">
                  <button
                    type="button"
                    className={`browser-icon-btn${detailTab === "headers" ? " browser-icon-btn--active" : ""}`}
                    aria-label="Headers"
                    onClick={() => setDetailTab("headers")}
                  >
                    <ListChecks size={12} />
                  </button>
                </Tooltip>
              </div>
              <div className="browser-network-detail__actions">
                <Tooltip content="Copy as fetch()" side="top">
                  <button
                    type="button"
                    className="browser-icon-btn"
                    aria-label="Copy as fetch"
                    onClick={() => navigator.clipboard?.writeText(buildFetchSnippet(selected)).catch(() => {})}
                  >
                    <Code2 size={12} />
                  </button>
                </Tooltip>
                <Tooltip content="Copy as cURL" side="top">
                  <button
                    type="button"
                    className="browser-icon-btn"
                    aria-label="Copy as cURL"
                    onClick={() => navigator.clipboard?.writeText(buildCurlSnippet(selected)).catch(() => {})}
                  >
                    <Terminal size={12} />
                  </button>
                </Tooltip>
                <Tooltip content="Close details" side="top">
                  <button
                    type="button"
                    className="browser-icon-btn"
                    aria-label="Close request details"
                    onClick={() => setSelectedId(null)}
                  >
                    <X size={12} />
                  </button>
                </Tooltip>
              </div>
            </div>

            {detailTab === "response" ? (
              <pre className="browser-code-block">
                {loadingBody
                  ? "Loading response body..."
                  : bodyError
                    ? bodyError
                    : formattedBody || "(empty response body)"}
              </pre>
            ) : (
              <div className="browser-kv-list">
                <div className="browser-kv-row"><span className="browser-kv-key">URL</span><span className="browser-kv-val">{selected.url}</span></div>
                <div className="browser-kv-row"><span className="browser-kv-key">Status</span><span className="browser-kv-val">{selected.status ?? selected.failedReason ?? "pending"}</span></div>
                {Object.entries(selected.responseHeaders ?? {}).map(([k, v]) => (
                  <div key={`res-${k}`} className="browser-kv-row"><span className="browser-kv-key">res:{k}</span><span className="browser-kv-val">{v}</span></div>
                ))}
                {Object.entries(selected.requestHeaders ?? {}).map(([k, v]) => (
                  <div key={`req-${k}`} className="browser-kv-row"><span className="browser-kv-key">req:{k}</span><span className="browser-kv-val">{v}</span></div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
