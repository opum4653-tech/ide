/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Select, Switch } from "@app/primitives";
import type { AgentRuntimeConfig, AgentRuntimeConfigPatch } from "@app/contract/ninsorAgentClient";

interface AgentsCheckpointsCardProps {
  config: AgentRuntimeConfig;
  onUpdateConfig: (patch: AgentRuntimeConfigPatch) => void;
}

export function AgentsCheckpointsCard({ config, onUpdateConfig }: AgentsCheckpointsCardProps) {
  return (
    <>
      <h3 className="settings-group-heading">Checkpoints & Post-Edit Verification</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Checkpoints Retention</div>
            <div className="settings-group__desc">
              Maximum pre-mutation rollback snapshots kept per workspace before older checkpoints rotate
            </div>
          </div>
          <div className="settings-group__control">
            <div className="settings-stepper">
              <button
                type="button"
                className="settings-stepper__btn"
                aria-label="Decrease Checkpoints Retention"
                disabled={config.maxCheckpoints <= 5}
                onClick={() => onUpdateConfig({ maxCheckpoints: Math.max(5, config.maxCheckpoints - 5) })}
              >
                -
              </button>
              <span className="settings-stepper__val">{config.maxCheckpoints}</span>
              <button
                type="button"
                className="settings-stepper__btn"
                aria-label="Increase Checkpoints Retention"
                onClick={() => onUpdateConfig({ maxCheckpoints: Math.min(200, config.maxCheckpoints + 5) })}
              >
                +
              </button>
            </div>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Verify TypeScript Diagnostics Automatically</div>
            <div className="settings-group__desc">
              Run isolated TS compiler checks immediately after agent code mutations
            </div>
          </div>
          <div className="settings-group__control">
            <Switch
              checked={config.autoVerifyTypes}
              aria-label="Verify TypeScript Diagnostics Automatically"
              onCheckedChange={(checked) => onUpdateConfig({ autoVerifyTypes: checked })}
            />
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Run Targeted Unit Tests on Edit</div>
            <div className="settings-group__desc">
              Prompt the agent to run affected unit specs before completing implementation turns
            </div>
          </div>
          <div className="settings-group__control">
            <Switch
              checked={config.autoVerifyTests}
              aria-label="Run Targeted Unit Tests on Edit"
              onCheckedChange={(checked) => onUpdateConfig({ autoVerifyTests: checked })}
            />
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Run Lint Gate on Modified Files</div>
            <div className="settings-group__desc">
              Validate lint rules on changed files after agent code edits
            </div>
          </div>
          <div className="settings-group__control">
            <Switch
              checked={config.autoVerifyLint}
              aria-label="Run Lint Gate on Modified Files"
              onCheckedChange={(checked) => onUpdateConfig({ autoVerifyLint: checked })}
            />
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Max Self-Heal Verification Retries</div>
            <div className="settings-group__desc">
              Maximum automated fix attempts when post-edit checks fail
            </div>
          </div>
          <div className="settings-group__control">
            <Select
              aria-label="Max Self-Heal Verification Retries"
              className="settings-select"
              value={String(config.verifyMaxRetries)}
              onValueChange={(val) => onUpdateConfig({ verifyMaxRetries: Number(val) || 0 })}
            >
              <option value="0">0 (Report only)</option>
              <option value="1">1 retry</option>
              <option value="2">2 retries</option>
              <option value="3">3 retries</option>
              <option value="5">5 retries</option>
            </Select>
          </div>
        </div>
      </div>
    </>
  );
}
