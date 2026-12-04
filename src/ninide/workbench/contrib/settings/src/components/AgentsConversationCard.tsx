/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { APP_BRAND_NAME } from "@ninide/platform/app-version";
import type {
  AgentRuntimeConfig,
  AgentRuntimeConfigPatch,
  ChatTextSize,
  NewMessageBehavior,
  QueuedManualBehavior,
} from "@ninide/ui-contract/pi-client";

interface AgentsConversationCardProps {
  config: AgentRuntimeConfig;
  defaultModel: string;
  availableModels: Array<{ id: string; label: string }>;
  onUpdateConfig: (patch: AgentRuntimeConfigPatch) => void;
  onDefaultModelChange: (modelId: string) => void;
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

export function AgentsConversationCard({
  config,
  defaultModel,
  availableModels,
  onUpdateConfig,
  onDefaultModelChange,
}: AgentsConversationCardProps) {
  return (
    <>
      <div className="settings-group__section-label">Conversation</div>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Text Size</div>
            <div className="settings-group__desc">Adjust the conversation text size</div>
          </div>
          <div className="settings-group__control">
            <select
              aria-label="Text Size"
              data-testid="agent-chat-text-size"
              className="settings-select"
              value={config.chatTextSize}
              onChange={(e) => onUpdateConfig({ chatTextSize: e.target.value as ChatTextSize })}
            >
              <option value="compact">Compact</option>
              <option value="default">Default</option>
              <option value="large">Large</option>
            </select>
          </div>
        </div>

        <ToggleRow
          title="Submit with Ctrl + Enter"
          desc="Ctrl+Enter submits chat, Enter inserts a newline, and primary actions move to Ctrl+Alt+Enter"
          checked={config.submitWithCtrlEnter}
          onToggle={() => onUpdateConfig({ submitWithCtrlEnter: !config.submitWithCtrlEnter })}
          testId="agent-submit-ctrl-enter"
        />

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Default Model</div>
            <div className="settings-group__desc">What model new agents use by default</div>
          </div>
          <div className="settings-group__control">
            <select
              aria-label="Default Model"
              data-testid="agent-default-model"
              className="settings-select"
              value={defaultModel}
              onChange={(e) => onDefaultModelChange(e.target.value)}
            >
              <option value="">{APP_BRAND_NAME} Default</option>
              {availableModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">New Messages</div>
            <div className="settings-group__desc">
              Choose the default behavior of messages sent while Agent is working
            </div>
          </div>
          <div className="settings-group__control">
            <select
              aria-label="New Messages"
              data-testid="agent-new-message-behavior"
              className="settings-select"
              value={config.newMessageBehavior}
              onChange={(e) => onUpdateConfig({ newMessageBehavior: e.target.value as NewMessageBehavior })}
            >
              <option value="queue">Queue</option>
              <option value="interrupt">Interrupt</option>
            </select>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Manually Sent Messages from Queue</div>
            <div className="settings-group__desc">
              Choose the default behavior of messages sent from the queue
            </div>
          </div>
          <div className="settings-group__control">
            <select
              aria-label="Manually Sent Messages from Queue"
              data-testid="agent-queued-manual-behavior"
              className="settings-select"
              value={config.queuedManualBehavior}
              onChange={(e) => onUpdateConfig({ queuedManualBehavior: e.target.value as QueuedManualBehavior })}
            >
              <option value="interrupt">Interrupt</option>
              <option value="next_turn">Next Turn</option>
            </select>
          </div>
        </div>

        <ToggleRow
          title="Code Block Word Wrap"
          desc="Wrap long lines in Agent conversation code blocks"
          checked={config.codeBlockWordWrap}
          onToggle={() => onUpdateConfig({ codeBlockWordWrap: !config.codeBlockWordWrap })}
          testId="agent-code-word-wrap"
        />

        <ToggleRow
          title="Agent Autocomplete"
          desc="Contextual suggestions while prompting Agent"
          checked={config.agentAutocomplete}
          onToggle={() => onUpdateConfig({ agentAutocomplete: !config.agentAutocomplete })}
          testId="agent-autocomplete"
        />

        <ToggleRow
          title="Auto-Approve Mode Transitions"
          desc={`Allow agent to switch to modes like Plan or Debug without asking. When off, ${APP_BRAND_NAME} asks first, but skips if unanswered within 15 seconds.`}
          checked={config.autoApproveModeTransitions}
          onToggle={() => onUpdateConfig({ autoApproveModeTransitions: !config.autoApproveModeTransitions })}
          testId="agent-auto-approve-mode"
        />
      </div>

      <div className="settings-group__section-label">Third-Party Imports</div>
      <div className="settings-group">
        <ToggleRow
          title="Include Third-Party Plugins, Skills, and Other Configs"
          desc="Automatically import agent configs from other tools"
          checked={config.includeThirdPartyConfigs}
          onToggle={() => onUpdateConfig({ includeThirdPartyConfigs: !config.includeThirdPartyConfigs })}
          testId="agent-third-party-imports"
        />
      </div>
    </>
  );
}
