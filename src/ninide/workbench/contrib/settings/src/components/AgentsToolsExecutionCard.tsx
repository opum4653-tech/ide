/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { ChevronDown, ChevronRight, X } from "lucide-react";
import { Button } from "@ninide/ui-primitives";
import type {
  AgentAllowlists,
  AgentRunMode,
  AgentRuntimeConfig,
  AgentRuntimeConfigPatch,
  ReadAccessScope,
} from "@ninide/ui-contract/pi-client";

interface AgentsToolsExecutionCardProps {
  config: AgentRuntimeConfig;
  onUpdateConfig: (patch: AgentRuntimeConfigPatch) => void;
}

type AllowlistCategory = keyof AgentAllowlists;

const ALLOWLIST_CATEGORIES: { id: AllowlistCategory; label: string; placeholder: string }[] = [
  { id: "shell", label: "Shell", placeholder: "e.g. npm test, git status" },
  { id: "mcp", label: "MCP", placeholder: "e.g. github, postgres" },
  { id: "fetch", label: "Fetch", placeholder: "e.g. docs.rs, github.com" },
  { id: "read", label: "Read", placeholder: "e.g. C:/SDK/headers" },
];

function runModeDesc(mode: AgentRunMode): string {
  if (mode === "auto_review") {
    return "A classifier will run for each action and decide whether it's safe to execute this command. Allowlists are still respected.";
  }
  if (mode === "full_access") {
    return "Run tools, terminal commands, and workspace edits immediately without prompts. Safety protections below still apply.";
  }
  return "Request confirmation before running terminal commands, writes, or external operations.";
}

function ToggleRow({
  title,
  desc,
  checked,
  onToggle,
  testId,
}: {
  title: string;
  desc: string;
  checked: boolean;
  onToggle: () => void;
  testId: string;
}) {
  return (
    <div className="settings-group__row">
      <div className="settings-group__info">
        <div className="settings-group__title">{title}</div>
        <div className="settings-group__desc">{desc}</div>
      </div>
      <div className="settings-group__control">
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          aria-label={title}
          data-testid={testId}
          className={"settings-switch" + (checked ? " settings-switch--on" : "")}
          onClick={onToggle}
        >
          <span className="settings-switch__thumb" />
        </button>
      </div>
    </div>
  );
}

export function AgentsToolsExecutionCard({
  config,
  onUpdateConfig,
}: AgentsToolsExecutionCardProps) {
  const [allowlistsOpen, setAllowlistsOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState<AllowlistCategory>("shell");
  const [patternInput, setPatternInput] = useState("");

  const activeItems = config.allowlists[activeCategory] ?? [];

  const handleAddPattern = () => {
    const trimmed = patternInput.trim();
    if (!trimmed) return;
    if (activeItems.includes(trimmed)) {
      setPatternInput("");
      return;
    }
    onUpdateConfig({
      allowlists: {
        ...config.allowlists,
        [activeCategory]: [...activeItems, trimmed],
      },
    });
    setPatternInput("");
  };

  const handleRemovePattern = (item: string) => {
    onUpdateConfig({
      allowlists: {
        ...config.allowlists,
        [activeCategory]: activeItems.filter((x) => x !== item),
      },
    });
  };

  return (
    <>
      <div className="settings-group__section-label">Context and Tools</div>
      <div className="settings-group">
        <ToggleRow
          title="Web Search Tool"
          desc="Allow Agent to search the web for relevant information"
          checked={config.webSearchEnabled}
          onToggle={() => onUpdateConfig({ webSearchEnabled: !config.webSearchEnabled })}
          testId="agent-web-search"
        />
        <ToggleRow
          title="Auto-Accept Web Search"
          desc="Skip approval dialog; Agent may run web searches automatically"
          checked={config.autoAcceptWebSearch}
          onToggle={() => onUpdateConfig({ autoAcceptWebSearch: !config.autoAcceptWebSearch })}
          testId="agent-auto-accept-web-search"
        />
        <ToggleRow
          title="Web Fetch Tool"
          desc="Allow Agent to fetch content from URLs"
          checked={config.webFetchEnabled}
          onToggle={() => onUpdateConfig({ webFetchEnabled: !config.webFetchEnabled })}
          testId="agent-web-fetch"
        />
        <ToggleRow
          title="Wait for MCP Authentication"
          desc="Wait indefinitely to authenticate when prompted. When off, skip authentication prompts after 30 seconds."
          checked={config.waitForMcpAuth}
          onToggle={() => onUpdateConfig({ waitForMcpAuth: !config.waitForMcpAuth })}
          testId="agent-wait-mcp-auth"
        />
      </div>

      <div className="settings-group__section-label">Execution and Approvals</div>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Run Mode</div>
            <div className="settings-group__desc">
              Choose how Agents run tools like command execution, MCP, and file writes.
            </div>
            <div className="settings-group__desc">{runModeDesc(config.runMode)}</div>
          </div>
          <div className="settings-group__control">
            <select
              aria-label="Run Mode"
              data-testid="agent-run-mode"
              className="settings-select"
              value={config.runMode}
              onChange={(e) => onUpdateConfig({ runMode: e.target.value as AgentRunMode })}
            >
              <option value="auto_review">Auto-Review</option>
              <option value="ask">Ask</option>
              <option value="full_access">Full Access</option>
            </select>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Read Access</div>
            <div className="settings-group__desc">
              Control whether agents can read files outside the workspace without approval
            </div>
          </div>
          <div className="settings-group__control">
            <select
              aria-label="Read Access"
              data-testid="agent-read-access"
              className="settings-select"
              value={config.readAccess}
              onChange={(e) => onUpdateConfig({ readAccess: e.target.value as ReadAccessScope })}
            >
              <option value="system">System</option>
              <option value="workspace">Workspace Only</option>
              <option value="prompt">Ask Outside</option>
            </select>
          </div>
        </div>

        <ToggleRow
          title="File-Deletion Protection"
          desc="Prevent Agent from deleting files automatically"
          checked={config.fileDeletionProtection}
          onToggle={() => onUpdateConfig({ fileDeletionProtection: !config.fileDeletionProtection })}
          testId="agent-file-deletion-protection"
        />

        <ToggleRow
          title="External-File Protection"
          desc="Prevent Agent from creating or modifying files outside of the workspace automatically"
          checked={config.externalFileProtection}
          onToggle={() => onUpdateConfig({ externalFileProtection: !config.externalFileProtection })}
          testId="agent-external-file-protection"
        />

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Allowlist Options</div>
            <div className="settings-group__desc">
              You can configure Shell, MCP, Fetch, and Read allowlists for Auto mode. However, Auto works well without these.
            </div>
          </div>
          <div className="settings-group__control">
            <button
              type="button"
              className="settings-btn"
              aria-expanded={allowlistsOpen}
              data-testid="agent-allowlists-toggle"
              onClick={() => setAllowlistsOpen((v) => !v)}
            >
              {allowlistsOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
          </div>
        </div>

        {allowlistsOpen && (
          <div className="settings-enterprise-body" data-testid="agent-allowlists-panel">
            <div className="settings-segmented-tabs">
              {ALLOWLIST_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  className={
                    "settings-segmented-tabs__btn" +
                    (activeCategory === cat.id ? " settings-segmented-tabs__btn--active" : "")
                  }
                  onClick={() => setActiveCategory(cat.id)}
                >
                  {cat.label} ({config.allowlists[cat.id].length})
                </button>
              ))}
            </div>
            <div className="settings-group__control settings-group__control--inline">
              <input
                type="text"
                className="settings-input"
                aria-label={`Add ${activeCategory} allowlist pattern`}
                placeholder={ALLOWLIST_CATEGORIES.find((c) => c.id === activeCategory)?.placeholder}
                value={patternInput}
                onChange={(e) => setPatternInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddPattern();
                  }
                }}
              />
              <Button size="sm" variant="primary" onClick={handleAddPattern}>
                Add
              </Button>
            </div>
            {activeItems.length > 0 ? (
              <div className="settings-segmented-tabs">
                {activeItems.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className="settings-segmented-tabs__btn"
                    title={`Remove ${item}`}
                    onClick={() => handleRemovePattern(item)}
                  >
                    <span>{item}</span> <X size={12} />
                  </button>
                ))}
              </div>
            ) : (
              <div className="settings-group__desc">No custom patterns configured for {activeCategory}.</div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
