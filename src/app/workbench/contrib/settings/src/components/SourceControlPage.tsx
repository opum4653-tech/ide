/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ExternalLink } from "lucide-react";
import { Button, Select } from "@app/ui-primitives";
import { product } from "@app/product";
import {
  agentRuntimeConfigUpdate,
  gitOriginInfo,
  openUrl,
  useAgentRuntimeConfig,
  type AgentRuntimeConfigPatch,
  type PrLinkDestination,
  type ReviewApproach,
  type ReviewProviderKind,
} from "@app/ui-contract/pi-client";
import { setToast } from "@app/ui-state/toast-store";

export function SourceControlPage() {
  const config = useAgentRuntimeConfig();

  const update = (patch: AgentRuntimeConfigPatch) => {
    void agentRuntimeConfigUpdate(patch).catch((err) => {
      setToast(err instanceof Error ? err.message : "Failed to save source control setting");
    });
  };

  const handleOpenOrigin = async () => {
    try {
      const info = await gitOriginInfo();
      if (!info.hasRemote || !info.webUrl) {
        setToast("No git remote 'origin' configured in the current workspace.");
        return;
      }
      await openUrl(info.webUrl);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Unable to inspect remote origin");
    }
  };

  return (
    <div className="settings-section" data-testid="settings-page-git">
      <h2 className="settings-section__title">Source Control</h2>

      <h3 className="settings-group-heading">Pull Requests</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Review Provider</div>
            <div className="settings-group__desc">
              Choose Origin, GitHub, or Graphite for pull request links and diff navigation
            </div>
          </div>
          <div className="settings-group__control">
            <Select
              aria-label="Review Provider"
              className="settings-select"
              value={config.reviewProvider}
              onValueChange={(val) => update({ reviewProvider: val as ReviewProviderKind })}
            >
              <option value="github">GitHub</option>
              <option value="origin">Origin</option>
              <option value="graphite">Graphite</option>
            </Select>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">PR Link Destination</div>
            <div className="settings-group__desc">{`Open pull request links inside ${product.nameShort} or in the default system browser`}</div>
          </div>
          <div className="settings-group__control">
            <Select
              aria-label="PR Link Destination"
              className="settings-select"
              value={config.prLinkDestination}
              onValueChange={(val) => update({ prLinkDestination: val as PrLinkDestination })}
            >
              <option value="in_app">{`Inside ${product.nameShort}`}</option>
              <option value="browser">Default Browser</option>
            </Select>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Manage Origin Settings</div>
            <div className="settings-group__desc">Open the detected remote repository settings page</div>
          </div>
          <div className="settings-group__control">
            <Button size="sm" variant="secondary" leadingIcon={<ExternalLink size={11} />} onClick={() => void handleOpenOrigin()}>
              Open
            </Button>
          </div>
        </div>
      </div>

      <h3 className="settings-group-heading">Agent Review</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Start Agent Review on Commit</div>
            <div className="settings-group__desc">Automatically review your changes for issues after each commit</div>
          </div>
          <div className="settings-group__control">
            <button
              type="button"
              role="switch"
              aria-checked={config.autoReviewOnCommit}
              aria-label="Start Agent Review on Commit"
              className={"settings-switch" + (config.autoReviewOnCommit ? " settings-switch--on" : "")}
              onClick={() => update({ autoReviewOnCommit: !config.autoReviewOnCommit })}
            >
              <span className="settings-switch__thumb" />
            </button>
          </div>
        </div>

        {config.autoReviewOnCommit && (
          <>
            <div className="settings-group__row">
              <div className="settings-group__info">
                <div className="settings-group__title">Include Submodules in Agent Review</div>
                <div className="settings-group__desc">Include changes from Git submodules in the review</div>
              </div>
              <div className="settings-group__control">
                <button
                  type="button"
                  role="switch"
                  aria-checked={config.reviewIncludeSubmodules}
                  aria-label="Include Submodules in Agent Review"
                  className={"settings-switch" + (config.reviewIncludeSubmodules ? " settings-switch--on" : "")}
                  onClick={() => update({ reviewIncludeSubmodules: !config.reviewIncludeSubmodules })}
                >
                  <span className="settings-switch__thumb" />
                </button>
              </div>
            </div>

            <div className="settings-group__row">
              <div className="settings-group__info">
                <div className="settings-group__title">Include Untracked Files in Agent Review</div>
                <div className="settings-group__desc">Include untracked files (new files not yet added to Git) in the review</div>
              </div>
              <div className="settings-group__control">
                <button
                  type="button"
                  role="switch"
                  aria-checked={config.reviewIncludeUntracked}
                  aria-label="Include Untracked Files in Agent Review"
                  className={"settings-switch" + (config.reviewIncludeUntracked ? " settings-switch--on" : "")}
                  onClick={() => update({ reviewIncludeUntracked: !config.reviewIncludeUntracked })}
                >
                  <span className="settings-switch__thumb" />
                </button>
              </div>
            </div>

            <div className="settings-group__row">
              <div className="settings-group__info">
                <div className="settings-group__title">Default Approach</div>
                <div className="settings-group__desc">Choose between quick or more thorough, higher-cost analysis</div>
              </div>
              <div className="settings-group__control">
                <Select
                  aria-label="Default Review Approach"
                  className="settings-select"
                  value={config.reviewApproach}
                  onValueChange={(val) => update({ reviewApproach: val as ReviewApproach })}
                >
                  <option value="quick">Quick</option>
                  <option value="thorough">Thorough</option>
                </Select>
              </div>
            </div>
          </>
        )}
      </div>

      <h3 className="settings-group-heading">Attribution</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Commit Attribution</div>
            <div className="settings-group__desc">{`Mark Agent commits as co-authored by ${product.nameShort}`}</div>
          </div>
          <div className="settings-group__control">
            <button
              type="button"
              role="switch"
              aria-checked={config.commitAttribution}
              aria-label="Commit Attribution"
              className={"settings-switch" + (config.commitAttribution ? " settings-switch--on" : "")}
              onClick={() => update({ commitAttribution: !config.commitAttribution })}
            >
              <span className="settings-switch__thumb" />
            </button>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">PR Attribution</div>
            <div className="settings-group__desc">{`Mark pull requests as created with ${product.nameShort}`}</div>
          </div>
          <div className="settings-group__control">
            <button
              type="button"
              role="switch"
              aria-checked={config.prAttribution}
              aria-label="PR Attribution"
              className={"settings-switch" + (config.prAttribution ? " settings-switch--on" : "")}
              onClick={() => update({ prAttribution: !config.prAttribution })}
            >
              <span className="settings-switch__thumb" />
            </button>
          </div>
        </div>
      </div>

      <h3 className="settings-group-heading">Branches & Safety Guards</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Branch Prefix</div>
            <div className="settings-group__desc">Prefix for new branches created by Agent (e.g., app/, agent/)</div>
          </div>
          <div className="settings-group__control">
            <input
              type="text"
              className="settings-input"
              aria-label="Branch Prefix"
              value={config.branchPrefix}
              onChange={(e) => update({ branchPrefix: e.target.value })}
              placeholder="app/"
            />
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Protect Main & Master Branches</div>
            <div className="settings-group__desc">Block accidental branch deletion on main/master</div>
          </div>
          <div className="settings-group__control">
            <button
              type="button"
              role="switch"
              aria-checked={config.protectMainBranch}
              aria-label="Protect Main & Master Branches"
              className={"settings-switch" + (config.protectMainBranch ? " settings-switch--on" : "")}
              onClick={() => update({ protectMainBranch: !config.protectMainBranch })}
            >
              <span className="settings-switch__thumb" />
            </button>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Block Force Push</div>
            <div className="settings-group__desc">Prevent destructive force pushes from automated agent workflows</div>
          </div>
          <div className="settings-group__control">
            <button
              type="button"
              role="switch"
              aria-checked={config.blockForcePush}
              aria-label="Block Force Push"
              className={"settings-switch" + (config.blockForcePush ? " settings-switch--on" : "")}
              onClick={() => update({ blockForcePush: !config.blockForcePush })}
            >
              <span className="settings-switch__thumb" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
