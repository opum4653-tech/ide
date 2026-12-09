/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { Button, Modal, Select } from "@app/ui-primitives";
import { product } from "@app/product";
import {
  agentRuntimeConfigUpdate,
  netRequiredDomains,
  netRunDiagnostics,
  useAgentRuntimeConfig,
  type AgentRuntimeConfigPatch,
  type BrowserAutomationMode,
  type HttpCompatibilityMode,
  type NetworkDiagnosticsReport,
  type RequiredDomainEntry,
} from "@app/ui-contract/pi-client";
import { setToast } from "@app/ui-state/toast-store";

export function BrowserNetworkPage() {
  const config = useAgentRuntimeConfig();
  const [domainsModalOpen, setDomainsModalOpen] = useState(false);
  const [domains, setDomains] = useState<RequiredDomainEntry[]>([]);
  const [diagReport, setDiagReport] = useState<NetworkDiagnosticsReport | null>(null);
  const [diagBusy, setDiagBusy] = useState(false);

  const update = (patch: AgentRuntimeConfigPatch) => {
    void agentRuntimeConfigUpdate(patch).catch((err) => {
      setToast(err instanceof Error ? err.message : "Failed to save Browser & Network setting");
    });
  };

  const handleCopyDomains = async () => {
    try {
      const list = await netRequiredDomains();
      await navigator.clipboard.writeText(list.map((d) => d.domain).join("\n"));
      setToast(`Copied ${list.length} required domains to clipboard.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Failed to copy domains");
    }
  };

  const handleShowDomains = async () => {
    try {
      const list = await netRequiredDomains();
      setDomains(list);
      setDomainsModalOpen(true);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Failed to load required domains");
    }
  };

  const handleRunDiagnostics = async () => {
    setDiagBusy(true);
    try {
      const report = await netRunDiagnostics();
      setDiagReport(report);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Diagnostics failed");
    } finally {
      setDiagBusy(false);
    }
  };

  return (
    <div className="settings-section" data-testid="settings-page-browser">
      <h2 className="settings-section__title">Browser & Network</h2>

      <h3 className="settings-group-heading">Browser</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Browser Automation</div>
            <div className="settings-group__desc">Select how the agent opens and controls interactive web pages</div>
          </div>
          <div className="settings-group__control">
            <Select
              aria-label="Browser Automation"
              className="settings-select"
              value={config.browserAutomationMode}
              onValueChange={(val) => update({ browserAutomationMode: val as BrowserAutomationMode })}
            >
              <option value="browser_tab">Browser Tab</option>
              <option value="headless">Headless Sandbox</option>
              <option value="external">External Browser</option>
              <option value="off">Disabled</option>
            </Select>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Browser Protection</div>
            <div className="settings-group__desc">Prevent Agent from automatically running Browser tools</div>
          </div>
          <div className="settings-group__control">
            <button
              type="button"
              role="switch"
              aria-checked={config.browserProtection}
              aria-label="Browser Protection"
              className={"settings-switch" + (config.browserProtection ? " settings-switch--on" : "")}
              onClick={() => update({ browserProtection: !config.browserProtection })}
            >
              <span className="settings-switch__thumb" />
            </button>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">{`Open Local Links in ${product.nameShort} Browser`}</div>
            <div className="settings-group__desc">Automatically open localhost development links inside the built-in Browser Tab</div>
          </div>
          <div className="settings-group__control">
            <button
              type="button"
              role="switch"
              aria-checked={config.openLocalLinksInBrowser}
              aria-label={`Open Local Links in ${product.nameShort} Browser`}
              className={"settings-switch" + (config.openLocalLinksInBrowser ? " settings-switch--on" : "")}
              onClick={() => update({ openLocalLinksInBrowser: !config.openLocalLinksInBrowser })}
            >
              <span className="settings-switch__thumb" />
            </button>
          </div>
        </div>
      </div>

      <h3 className="settings-group-heading">Network</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">HTTP Compatibility Mode</div>
            <div className="settings-group__desc">
              HTTP/2 is recommended for low-latency streaming. In some corporate proxy and VPN environments, lower modes may be needed.
            </div>
          </div>
          <div className="settings-group__control">
            <Select
              aria-label="HTTP Compatibility Mode"
              className="settings-select"
              value={config.httpMode}
              onValueChange={(val) => update({ httpMode: val as HttpCompatibilityMode })}
            >
              <option value="http2">HTTP/2</option>
              <option value="http1">HTTP/1.1</option>
              <option value="auto">Auto</option>
            </Select>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">HTTP/HTTPS Proxy Server URL</div>
            <div className="settings-group__desc">Optional outbound proxy endpoint for enterprise firewalls</div>
          </div>
          <div className="settings-group__control">
            <input
              type="url"
              className="settings-input"
              value={config.proxyUrl}
              onChange={(e) => update({ proxyUrl: e.target.value })}
              placeholder="http://127.0.0.1:7890"
            />
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Required Domains</div>
            <div className="settings-group__desc">
              These domains are computed from your active AI providers and services. Add them to your firewall or proxy allowlist.
            </div>
          </div>
          <div className="settings-group__control settings-group__control--inline">
            <Button size="sm" variant="secondary" onClick={() => void handleCopyDomains()}>
              Copy Domains
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void handleShowDomains()}>
              Show
            </Button>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Network Diagnostics</div>
            <div className="settings-group__desc">Check live DNS resolution and HTTP connectivity to active AI services</div>
          </div>
          <div className="settings-group__control">
            <Button size="sm" variant="secondary" disabled={diagBusy} onClick={() => void handleRunDiagnostics()}>
              {diagBusy ? "Running…" : "Run Diagnostic"}
            </Button>
          </div>
        </div>

        {diagReport && (
          <div className="settings-group__row">
            <pre className="settings-code-block" style={{ width: "100%" }}>
              {diagReport.checks
                .map(
                  (c) =>
                    `${c.ok ? "PASS" : "FAIL"}  ${c.id.padEnd(32)}  ${String(c.latencyMs).padStart(4)}ms  ${c.httpStatus ? `HTTP ${c.httpStatus}` : (c.error || "unreachable")}`,
                )
                .join("\n")}
            </pre>
          </div>
        )}
      </div>

      <Modal open={domainsModalOpen} onClose={() => setDomainsModalOpen(false)} title="Required Network Domains">
        <pre className="settings-code-block">
          {domains.map((d) => `${d.domain}  (${d.label})`).join("\n")}
        </pre>
      </Modal>
    </div>
  );
}
