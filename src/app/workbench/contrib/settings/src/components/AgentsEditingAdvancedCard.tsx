/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Select } from "@app/ui-primitives";
import type {
  AgentRuntimeConfig,
  AgentRuntimeConfigPatch,
  CompactionThreshold,
} from "@app/ui-contract/pi-client";

interface AgentsEditingAdvancedCardProps {
  config: AgentRuntimeConfig;
  onUpdateConfig: (patch: AgentRuntimeConfigPatch) => void;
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

export function AgentsEditingAdvancedCard({
  config,
  onUpdateConfig,
}: AgentsEditingAdvancedCardProps) {
  return (
    <>
      <h3 className="settings-group-heading">Applying Changes</h3>
      <div className="settings-group">
        <ToggleRow
          title="Inline Diffs"
          desc="Show inline diff decorations in the editor instead of only showing changes in the review panel"
          checked={config.inlineDiffs}
          onToggle={() => onUpdateConfig({ inlineDiffs: !config.inlineDiffs })}
          testId="agent-inline-diffs"
        />
        <ToggleRow
          title="Auto Format on Agent Finish"
          desc="Automatically format files when the agent finishes"
          checked={config.autoFormatOnFinish}
          onToggle={() => onUpdateConfig({ autoFormatOnFinish: !config.autoFormatOnFinish })}
          testId="agent-auto-format"
        />
      </div>

      <h3 className="settings-group-heading">Terminal and Editing</h3>
      <div className="settings-group">
        <ToggleRow
          title="Legacy Terminal Tool"
          desc="Use the legacy terminal tool in agent mode, for use on systems with unsupported shell configurations"
          checked={config.legacyTerminalTool}
          onToggle={() => onUpdateConfig({ legacyTerminalTool: !config.legacyTerminalTool })}
          testId="agent-legacy-terminal"
        />
        <ToggleRow
          title="Toolbar on Selection"
          desc="Show the Add to Chat button when selecting code"
          checked={config.toolbarOnSelection}
          onToggle={() => onUpdateConfig({ toolbarOnSelection: !config.toolbarOnSelection })}
          testId="agent-toolbar-selection"
        />
        <ToggleRow
          title="Themed Diff Backgrounds"
          desc="Use themed background colors for inline code diffs"
          checked={config.themedDiffBackgrounds}
          onToggle={() => onUpdateConfig({ themedDiffBackgrounds: !config.themedDiffBackgrounds })}
          testId="agent-themed-diff"
        />
        <ToggleRow
          title="Terminal Hint"
          desc="Show an Open worktree link in the Terminal when the Agent works in a worktree"
          checked={config.terminalHint}
          onToggle={() => onUpdateConfig({ terminalHint: !config.terminalHint })}
          testId="agent-terminal-hint"
        />
      </div>

      <h3 className="settings-group-heading">Advanced Agent Intelligence</h3>
      <div className="settings-group">
        <ToggleRow
          title="Post-Edit TypeScript Diagnostics"
          desc="Run coalesced TypeScript diagnostics after file edits and feed errors back to Agent"
          checked={config.postEditDiagnostics}
          onToggle={() => onUpdateConfig({ postEditDiagnostics: !config.postEditDiagnostics })}
          testId="agent-post-edit-diagnostics"
        />

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Loop-Breaker Guard</div>
            <div className="settings-group__desc">
              Block repeating identical tool calls or oscillating failure loops automatically
            </div>
          </div>
          <div className="settings-group__control settings-group__control--inline">
            <Select
              aria-label="Loop-Breaker Max Repeats"
              data-testid="agent-loop-breaker-repeats"
              className="settings-select"
              disabled={!config.loopBreakerEnabled}
              value={String(config.loopBreakerMaxRepeats)}
              onValueChange={(val) => onUpdateConfig({ loopBreakerMaxRepeats: Number(val) })}
            >
              <option value="2">2 repeats</option>
              <option value="3">3 repeats</option>
              <option value="5">5 repeats</option>
              <option value="8">8 repeats</option>
            </Select>
            <button
              type="button"
              role="switch"
              aria-checked={config.loopBreakerEnabled}
              aria-label="Loop-Breaker Guard"
              data-testid="agent-loop-breaker"
              className={"settings-switch" + (config.loopBreakerEnabled ? " settings-switch--on" : "")}
              onClick={() => onUpdateConfig({ loopBreakerEnabled: !config.loopBreakerEnabled })}
            >
              <span className="settings-switch__thumb" />
            </button>
          </div>
        </div>

        <ToggleRow
          title="Secret Scrubber"
          desc="Redact API keys, tokens, and private keys from tool output before reaching model context"
          checked={config.secretScrubberEnabled}
          onToggle={() => onUpdateConfig({ secretScrubberEnabled: !config.secretScrubberEnabled })}
          testId="agent-secret-scrubber"
        />

        <ToggleRow
          title="Workspace Privacy Lock (Local-Only Models)"
          desc="Block cloud LLM API egress and restrict model routing and failover strictly to local providers (Ollama, LM Studio, vLLM)"
          checked={config.localOnlyMode}
          onToggle={() => onUpdateConfig({ localOnlyMode: !config.localOnlyMode })}
          testId="agent-local-only-mode"
        />

        <ToggleRow
          title="Pre-Mutation File Checkpoints"
          desc="Capture file snapshot checkpoints before destructive or multi-file mutations"
          checked={config.preMutationCheckpoints}
          onToggle={() => onUpdateConfig({ preMutationCheckpoints: !config.preMutationCheckpoints })}
          testId="agent-pre-mutation-checkpoints"
        />

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Max Subagent Concurrency</div>
            <div className="settings-group__desc">
              Maximum parallel worktree and swarm workers per task
            </div>
          </div>
          <div className="settings-group__control">
            <Select
              aria-label="Max Subagent Concurrency"
              data-testid="agent-max-subagent-concurrency"
              className="settings-select"
              value={String(config.maxSubagentConcurrency)}
              onValueChange={(val) => onUpdateConfig({ maxSubagentConcurrency: Number(val) })}
            >
              <option value="1">1 worker</option>
              <option value="2">2 workers</option>
              <option value="4">4 workers</option>
              <option value="6">6 workers</option>
              <option value="8">8 workers</option>
            </Select>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Auto-Compaction Threshold</div>
            <div className="settings-group__desc">
              Trigger background context summarization when prompt usage crosses threshold
            </div>
          </div>
          <div className="settings-group__control">
            <Select
              aria-label="Auto-Compaction Threshold"
              data-testid="agent-compaction-threshold"
              className="settings-select"
              value={String(config.compactionThreshold)}
              onValueChange={(raw) => {
                onUpdateConfig({
                  compactionThreshold: (raw === "70" || raw === "80" || raw === "90" || raw === "off"
                    ? raw
                    : "80") as CompactionThreshold,
                });
              }}
            >
              <option value="70">70% context</option>
              <option value="80">80% context</option>
              <option value="90">90% context</option>
              <option value="off">Off</option>
            </Select>
          </div>
        </div>
      </div>
    </>
  );
}
