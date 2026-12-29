/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { contextBridge, ipcRenderer, webUtils } from "electron";

// Apply persisted theme polarity synchronously before first paint (VS Code preload pattern)
// so light/day users never see a dark flash and fresh installs default to dark.
if (typeof process !== "undefined" && Array.isArray(process.argv)) {
  const themeArg = process.argv.find((arg) => arg.startsWith("--app-initial-theme="));
  if (themeArg) {
    const initialTheme = themeArg.endsWith("=light") ? "light" : "dark";
    const applyTheme = () => {
      document.documentElement?.setAttribute("data-theme", initialTheme);
    };
    if (document.documentElement) applyTheme();
    else document.addEventListener("DOMContentLoaded", applyTheme, { once: true });
  }
}
import {
  AGENT_BRIDGE_EVENT_CHANNELS,
  AGENT_BRIDGE_INVOKE_CHANNELS,
} from "@app/platformAgent/common";
import {
  BROWSER_INVOKE_CHANNELS,
  CHANNEL_ALIASES,
  isAllowedInvokeChannel,
  SESSION_FILE_REVIEW_INVOKE_CHANNELS,
} from "./ipcAllowlist.ts";
import { createAgentBridge } from "./agentBridge.ts";

const allowedInvokeChannels = new Set([
  ...AGENT_BRIDGE_INVOKE_CHANNELS,

  "plugin:hash-content",
   
  "agent:abort", "agent:auth-status", "agent:commands-list", "agent:current-model", "agent:deepseek-cordis-invoke", "agent:deepseek-cordis-snapshot", "agent:deepseek-pi-describe", "agent:dispose",
  "agent:event-log", "agent:event-log-replay", "agent:event-log-surface-attach", "agent:event-log-surface-detach", "agent:document-restore", "agent:extensions-reload", "agent:follow-up", "agent:init", "agent:ensure-new-session", "agent:load-session", "agent:new-session", "agent:plugin-config", "agent:plugin-enable", "agent:plugin-list", "agent:plugin-inventory", "agent:plugin-snapshot", "agent:plugin-readiness", "agent:plugin-events", "agent:tools-list",
  "agent:session-surface-acquire", "agent:session-surface-release", "agent:session-surface-list",
  "agent:preset-current", "agent:preset-default-save", "agent:preset-select", "agent:presets-list", "agent:profile-install", "agent:profile-install-default-pi", "agent:profile-packages", "agent:profile-remove", "agent:prompt",
  "agent:providers-benchmark", "agent:providers-delete-model", "agent:providers-delete-provider", "agent:providers-fetch-models", "agent:providers-list", "agent:providers-policy", "agent:providers-save-model", "agent:providers-save-provider", "agent:providers-sync-server", "agent:providers-toggle-model", "agent:remote-contributions", "agent:renderer-plugin-boot",
  "agent:renderer-plugin-entries", "agent:renderer-plugin-module", "agent:resolve-permission", "agent:resolve-question", "agent:resource-inventory", "agent:session-messages", "agent:session-info", "agent:session-metadata-clear", "agent:session-usage",
  "agent:stream-port", "agent:plugin-reload", "agent:plugin-state-get", "agent:plugin-state-reset", "agent:extension-policy-reload", "agent:extension-policy-get", "agent:extension-policy-save",
  "agent:prompt-content", "agent:set-thinking-level", "agent:set-permission-mode", "agent:approve-plan", "agent:revise-plan", "agent:reject-plan", "agent:workspace-search",
  "agent:compact", "agent:set-auto-compaction", "agent:set-auto-retry", "agent:abort-retry", "agent:abort-bash",
  "agent:set-steering-mode", "agent:set-follow-up-mode", "agent:session-stats", "agent:thinking-levels",
  "agent:compaction-settings", "agent:session-tree", "agent:fork-session",
  "agent:set-model", "agent:steer", "agent:transaction-list", "agent:transaction-receipt", "agent:runtime-config-get", "agent:runtime-config-update", "agents_defaults_get", "agents_defaults_save", "agents_delete", "agents_get",
  "agents_list", "agents_save", "agents_template", "dsh:remote", "dsh:remote-register", "dsh:remote-unregister", "dsh:rpc", "harness:address",
  "harness:recovery-claim", "harness:recovery-list", "harness:recovery-resolve", "harness:recovery-status", "harness:resume-token", "harness:resume-token-set", "harness:session-cursors", "harness:session-cursors-set",
   
  "progress:list", "progress:cancel", "progress:retry",
   
  "audit:list", "audit:record", "audit:clear", "audit:export",
   
  "host:data-dir", "host:data-dir-set", "host:data-dir-reset", "host:relaunch",
   
  "agent:paths",
   
  "casdoor:ai-capabilities", "casdoor:audit-list", "casdoor:authorize", "casdoor:authorize-decision", "casdoor:authorize-resource", "casdoor:billing-order-create", "casdoor:billing-order-expire", "casdoor:billing-order-refund",
  "casdoor:billing-orders", "casdoor:billing-plan-upsert", "casdoor:billing-plans", "casdoor:billing-subscription", "casdoor:can", "casdoor:capabilities", "casdoor:commercial-model-catalog", "casdoor:config-get",
  "casdoor:config-save", "casdoor:credits-expire", "casdoor:credits-get", "casdoor:credits-grant", "casdoor:credits-ledger", "casdoor:credits-pricing", "casdoor:credits-pricing-update", "casdoor:credits-quote",
  "casdoor:credits-reconciliation", "casdoor:credits-reconciliation-export", "casdoor:credits-release", "casdoor:credits-reserve", "casdoor:credits-settle", "casdoor:credits-welcome", "casdoor:delete-all-sessions", "casdoor:delete-session",
  "casdoor:gateway-health", "casdoor:get-organization", "casdoor:group-add", "casdoor:group-delete", "casdoor:group-update", "casdoor:introspect-token", "casdoor:list-account-linking", "casdoor:list-groups",
  "casdoor:list-organizations", "casdoor:list-permissions", "casdoor:list-roles", "casdoor:list-rules", "casdoor:list-sessions", "casdoor:list-users", "casdoor:login", "casdoor:logout",
  "casdoor:member-revocation", "casdoor:member-revocations", "casdoor:open-management", "casdoor:open-membership-management", "casdoor:organization-add", "casdoor:organization-delete", "casdoor:organization-update", "casdoor:permission-add",
  "casdoor:permission-delete", "casdoor:permission-update", "casdoor:refresh", "casdoor:resource-create", "casdoor:resource-delete", "casdoor:resource-get", "casdoor:resource-list", "casdoor:resource-update",
  "casdoor:role-add", "casdoor:role-delete", "casdoor:role-update", "casdoor:rule-add", "casdoor:rule-delete", "casdoor:rule-update", "casdoor:runtime-policy-get", "casdoor:session-list",
  "casdoor:session-register", "casdoor:session-unregister", "casdoor:status", "casdoor:tenant-audit-list", "casdoor:tenant-health", "casdoor:tenant-policy-get", "casdoor:tenant-policy-update", "casdoor:tenant-select",
  "casdoor:unlink-account", "casdoor:user-add", "casdoor:user-delete", "casdoor:user-invite", "casdoor:user-update", "casdoor:wallet-credits", "casdoor:wallet-ledger", "casdoor:wallet-select",
  "casdoor:wallet-selected", "casdoor:wallets-list", "casdoor:webhook-deliver", "casdoor:webhook-subscription-list", "casdoor:webhook-subscription-update", "casdoor:weknora-token-exchange", "casdoor:workbench-summary",
   
  "collaboration:a2a-agent-card", "collaboration:a2a-task-get", "collaboration:a2a-task-submit", "collaboration:ack-inbox", "collaboration:approval-decide", "collaboration:approval-request", "collaboration:delegation-grant", "collaboration:delegation-revoke",
  "collaboration:execute", "collaboration:federated-grant-issue", "collaboration:federated-grant-revoke", "collaboration:federated-grants", "collaboration:identity-get", "collaboration:identity-update", "collaboration:network-agreement-revoke", "collaboration:network-award",
  "collaboration:network-bid", "collaboration:network-negotiate", "collaboration:network-offer", "collaboration:network-peer", "collaboration:network-proposal", "collaboration:network-retry", "collaboration:network-trust", "collaboration:network-trust-root-add",
  "collaboration:network-trust-root-revoke", "collaboration:organization-member", "collaboration:organization-member-remove", "collaboration:propose", "collaboration:propose-task", "collaboration:room-member-add", "collaboration:room-member-remove", "collaboration:side-effect-approve",
  "collaboration:side-effect-cancel", "collaboration:side-effect-complete", "collaboration:side-effect-create", "collaboration:snapshot", "collaboration:task-control", "collaboration:workflow-control", "collaboration:workflow-execute", "collaboration:workflow-propose",
  "collaboration:workflow-status",
   
  "prompt_history", "rewind_execute", "rewind_points", "session_fork", "session_search", "sessions:delete", "sessions:list", "sessions:list-workspaces",
  ...SESSION_FILE_REVIEW_INVOKE_CHANNELS,
  "sessions:rename", "sessions:set-all-archived", "sessions:set-archived", "sessions:set-expert", "sessions:set-pinned", "startup:clone-repo", "startup:connect-ssh", "startup:get-execution-target", "startup:list-ssh-hosts", "startup:set-execution-target", "workspace:archive-session", "workspace:create", "workspace:delete", "workspace:insert-before",
  "workspace:insert-session-before", "workspace:list", "workspace:rename", "workspace:analyze", "workspace:analysis-status",
  "diagnostics:record",
  ...BROWSER_INVOKE_CHANNELS,

  "mcp:config-path", "mcp:config-read", "mcp:config-save",
  "mcp:delete", "mcp:list", "mcp:status", "mcp:toggle", "mcp:upsert",
  "app:channel", "permission:get-scope", "permission:list", "permission:mode-get", "permission:mode-set", "permission:save", "permission:set-scope", "permission_list", "permission_save", "storage:collaboration-bootstrap", "storage:metrics", "storage:metrics-history",
  "storage:renderer-list", "storage:renderer-read", "storage:renderer-remove", "storage:renderer-write",
  "storage:task-bootstrap", "storage:workspace-bootstrap", "subagents:get-config", "subagents:set-config", "subagents_config_get", "subagents_config_save",
  "weknora:ask", "weknora:list-knowledge-bases", "weknora:status",
   
  "skills:add", "skills:list", "skills:remove", "skills:toggle",
   
  "pi-bridge-text:parse-frontmatter", "pi-bridge-text:strip-frontmatter",
  "pi-bridge-text:truncate-head", "pi-bridge-text:truncate-tail", "pi-bridge-text:truncate-line",
  "pi-bridge-text:generate-diff", "pi-bridge-text:generate-patch",
  "pi-bridge-image:detect-mime", "pi-bridge-image:resize", "pi-bridge-image:resize-file", "pi-bridge-image:convert-to-png",
  "pi-bridge-skills:load", "pi-bridge-skills:load-from-dir", "pi-bridge-skills:format-for-prompt",
   
  "calendar:create", "calendar:delete", "calendar:list", "calendar:update", "knowledge-sources:list", "knowledge-sources:save", "notify-channels:list", "notify-channels:save",
   
  "folder-trust:grant", "folder-trust:is-trusted", "folder-trust:list", "folder-trust:revoke", "folder_trust_respond",
  "notify:dispatch", "policy:get", "policy:save",
  "app:auto-update-state", "app:check-updates", "app:download-update", "app:install-updates", "app:update-config-get", "app:update-config-set", "storage-sources:list", "storage-sources:save", "task_kill", "tasks:add", "tasks:clear-completed", "tasks:delete", "tasks:list", "tasks:update",
  "memory:add", "memory:delete", "memory:list", "memory:update",
   
  "storage:backup-create", "storage:backup-restore",
  "terminal:profiles", "terminal:create", "terminal:attachAgentPty", "terminal:input", "terminal:kill", "terminal:resize",
   
  "artifacts:index", "artifacts:history", "artifacts:restore", "artifacts:diff",
  "artifacts:brain-list", "artifacts:brain-read", "artifacts:brain-save",
  "secrets:submit",
   
  "git:status", "git:diff", "git:log", "git:stage", "git:commit",
  "git:branches", "git:checkout", "git:discard", "git:origin-info", "git:worktrees", "git:worktree-add", "git:worktree-remove", "git:generate-commit-msg",
  "worktrees:list", "worktrees:prune", "worktrees:remove",
  "net:required-domains", "net:run-diagnostics",
  "workspace:ignore-read", "workspace:ignore-write", "workspace:ignore-files", "workspace:ignore-test",
  "settings:export-bundle", "settings:import-bundle",
  "repomap:summary", "repomap:symbols", "repomap:impact",
  "checkpoint:create", "checkpoint:list", "checkpoint:restore",
  "commands:list-custom", "commands:save-custom", "commands:delete-custom",
  "outputStyles:list", "outputStyles:set", "statusLine:get", "statusLine:set", "statusLine:update",
  "sessionBackground:list", "sessionBackground:detach", "sessionBackground:read", "sessionBackground:remove",
  "teams:create", "teams:delete", "teams:status",
   
  "inspiration_generate",
   
  "connectors_cli_auth", "connectors_cli_auth_cancel", "connectors_cli_skills_dir", "connectors_cli_status", "connectors_cli_unauth", "connectors_default_root", "connectors_icon", "connectors_list_roots",
   
  "extension:needs-review-state", "extension:approve-needs-review", "extension:reject-needs-review",
  "connectors_load", "connectors_read_mcp_config", "experts_default_root", "experts_image_bytes", "experts_link_agents", "experts_list_roots", "experts_load", "experts_read_agent_prompt",
  "experts_thumbnail", "library:list", "library:read", "library:remove", "marketplace_action", "marketplace_list", "pi_clear_session_expert", "pi_set_session_expert", "plugins_action", "plugins_list",
   
  "export_text_file", "list_dir", "open_url", "shell:open-external", "shellfs:browse-directory", "shellfs:export-text", "shellfs:import-file", "shellfs:list-dir",
  "shellfs:mkdir", "shellfs:open-path", "shellfs:open-url", "shellfs:read-file-base64", "shellfs:read-text", "shellfs:remove", "shellfs:reveal", "shellfs:stat",
  "shellfs:write-text",
  "computerUse:companion-state", "computerUse:cursor-state", "computerUse:companion-move", "computerUse:companion-resize", "computerUse:companion-stop", "computerUse:companion-dismiss",
   
  "app:quit", "clipboard:read-text", "clipboard:write-text", "debug:force-reload", "debug:info", "debug:reload", "debug:toggle-devtools", "dialog:open", "dialog:save", "internal_reload", "voice:start", "voice:stop", "voice:live-start", "voice:live-audio", "voice:live-stop", "window:close", "window:edit", "window:is-maximized", "window:minimize", "window:toggle-maximize", "window:set-titlebar-overlay",
   
  "email:accounts", "email:ack-inbox", "email:action-center-create-reminders", "email:action-center-query", "email:analyses", "email:attachment-download", "email:attachments", "email:audit",
  "email:cancel-pending-send", "email:cancel-processing-plan", "email:cancel-scheduled-send", "email:confirm-processing-plan", "email:contact-projection", "email:create-draft", "email:create-reminder", "email:create-reminders-from-analysis",
  "email:delete-rule", "email:digest", "email:drafts", "email:execute-processing-plan", "email:labels", "email:link-analysis", "email:move-to-project", "email:pending-sends",
  "email:prepare-processing-plan", "email:prepare-schedule-send", "email:prepare-send", "email:processing-plans", "email:project-threads", "email:provider-diagnostics", "email:queue-send", "email:registry-diagnostics",
  "email:registry-list", "email:registry-readiness", "email:registry-reauthorize", "email:registry-register", "email:registry-remove", "email:registry-set-enabled", "email:reply-zero", "email:review-analysis",
  "email:rules", "email:run-rule", "email:run-scheduled-rules", "email:save-analysis", "email:save-rule", "email:schedule-send", "email:scheduled-sends", "email:send-draft",
  "email:sender-policy", "email:share-thread", "email:sync", "email:sync-states", "email:thread", "email:threads", "email:threads-page", "email:triage",
  "email:unsubscribe", "email:update", "email:update-workspace-tags", "email:workspace-tags",
  "email:invalidate-provider",
   
  "workbuddy_import_confirm", "workbuddy_import_preview", "workbuddy_import_rollback", "workbuddy_import_status",
   
  "mcp_auth_cancel", "mcp_auth_status", "mcp_auth_trigger", "skills_catalog_default_root", "skills_catalog_list_roots", "skills_catalog_load", "skills_catalog_read_skill", "tasks_list",
]);

const channelAliases = CHANNEL_ALIASES;

const allowedEventChannels = new Set([
  ...AGENT_BRIDGE_EVENT_CHANNELS,
  "app:auto-update-available",
  "terminal:output", "terminal:exit", "app:auto-update-progress", "app:auto-update-downloaded", "app:auto-update-state", "app:update-config-changed",
  "connector://cli-auth-url",
  "connector://cli-auth-log",
  "connector://cli-auth-done",
  "app://window-resized",
  "app://window-shown",
  "app://agent-event",
  "app://plugin-event",
  "app://collaboration-update",
  "app://pi-stream-port",
  "dsh://rpc",
  "pi://event",
  "pi://update",
  "pi://complete",
  "pi://error",
  "pi://notification",
  "pi://permission",
  "pi://question",

  "pi://request-resolved",
  "pi://summary",
  "pi://turn-error",
  "pi://telemetry",
  "pi://mcp-status",
  "pi://folder-trust",
  "pi://plan-mode",
  "pi://permission-mode",
  "pi://task-update",
  "pi://models-update",
  "pi://thinking-level-update",
  "pi://agent-died",
  "pi://subagent",
  "pi://extension-ui",
  "voice://event",
  "voice://live-event",
  "casdoor://auth",
  "casdoor://lifecycle",
  "app://workbench-scope",
  "app://agent-runtime-config-changed",
  "app://defaults-changed",
  "app://providers-changed",
  "app://workspaces-changed",
  "app://background-sessions-changed",
  "app://agent-slot-event",
  "workspace://fs-changed",
  "workspace://git-changed",
  "domain://changed",
  "casdoor://member-revocation",
  "casdoor://casdoor-webhook",
  "app:server-announcement",
  "app://workspace-analysis",
  "browser://state",
  "browser://agent-action",
  "browser://open-request",
  "browser://confirm-request",
  "browser://context-action",
  "browser://element-inspected",
  "computerUse:companion-event",
  "computerUse:cursor-event",
  "diagnostics://incident",
  "electron-bridge-status",
]);

const BRIDGE_FAILURE_THRESHOLD = 3;

const bridgeHealth = {
  available: true,
  consecutiveFailures: 0,
  lastError: null as Error | null,
  lastUpdated: Date.now(),

  hostCore: null as { mode: "ok" | "degraded" | "unavailable"; crashes: number; lastReason?: string } | null,
};

function recordBridgeFailure(error: unknown): { available: boolean; lastError: Error | null; poisoned: boolean } {
  bridgeHealth.consecutiveFailures += 1;
  bridgeHealth.lastError = error instanceof Error ? error : new Error(String(error));
  bridgeHealth.lastUpdated = Date.now();
  const poisoned = isElectronBridgeUnavailable(error) && bridgeHealth.consecutiveFailures >= BRIDGE_FAILURE_THRESHOLD;
  if (poisoned) {
    bridgeHealth.available = false;
  }
  return { available: bridgeHealth.available, lastError: bridgeHealth.lastError, poisoned };
}

function recordBridgeSuccess(): void {
  if (bridgeHealth.consecutiveFailures === 0 && bridgeHealth.available) return;
  bridgeHealth.consecutiveFailures = 0;
  bridgeHealth.lastError = null;
  bridgeHealth.lastUpdated = Date.now();
  bridgeHealth.available = true;
}

function isElectronBridgeUnavailable(error: unknown): boolean {
  if (!error) return false;
  const message = error instanceof Error ? error.message : String(error);

  return /An object could not be cloned|could not be cloned|No handler registered|IPC channel is empty|preload script/i.test(message);
}

function invokeIpc<T = unknown>(channel: string, args?: unknown): Promise<T> {
  const normalized = channelAliases[channel] ?? channel;
  if (!isAllowedInvokeChannel(channel, allowedInvokeChannels, channelAliases)) {
    return Promise.reject(new Error(`invalid IPC channel: ${channel}`));
  }

  return (ipcRenderer.invoke(normalized, args) as Promise<T>).then(
    (result) => {
      recordBridgeSuccess();
      return result;
    },
    (error: unknown) => {
      recordBridgeFailure(error);
      if (isElectronBridgeUnavailable(error)) {
        const wrapped = new Error(`electron bridge unavailable: ${error instanceof Error ? error.message : String(error)}`);
        (wrapped as Error & { code?: string }).code = "ELECTRON_BRIDGE_UNAVAILABLE";
        throw wrapped;
      }
      throw error;
    },
  );
}

function listenIpc(channel: string, handler: (payload: unknown) => void): () => void {
  if (!allowedEventChannels.has(channel)) {
    return () => undefined;
  }

  let active = true;
  const wrapped = (_event: unknown, payload: unknown) => {
    if (!active) return;
    try {
      handler(payload);
    } catch (error) {
      recordBridgeFailure(error);
    }
  };
  try {
    ipcRenderer.on(channel, wrapped);
  } catch (error) {
    recordBridgeFailure(error);
    return () => undefined;
  }
  return () => {
    active = false;
    try { ipcRenderer.off(channel, wrapped); } catch { }
  };
}

const api = {
	apiVersion: 1 as const,

  getElectronBridgeStatus: () => ({
    available: bridgeHealth.available,
    consecutiveFailures: bridgeHealth.consecutiveFailures,
    lastErrorMessage: bridgeHealth.lastError?.message ?? null,
    lastUpdated: bridgeHealth.lastUpdated,
    hostCore: bridgeHealth.hostCore ?? undefined,
  }),
  isElectronBridgeUnavailable: (error: unknown) => isElectronBridgeUnavailable(error),

  listenSafe: listenIpc,
  invoke: invokeIpc,
  rpc: {
    request: (message: unknown) => invokeIpc("dsh:rpc", message),
    onMessage: (handler: (message: unknown) => void) => listenIpc("dsh://rpc", handler),
  },
  harness: {
    address: () => invokeIpc("harness:address"),
    loadSessionCursors: () => invokeIpc("harness:session-cursors"),
    saveSessionCursors: (cursor: unknown) => invokeIpc("harness:session-cursors-set", cursor),
  },
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },

  shell: {
    openExternal(url: string) {
      return invokeIpc("shell:open-external", url);
    },
  },

  clipboard: {
    readText: () => invokeIpc("clipboard:read-text"),
    writeText: (text: string) => invokeIpc("clipboard:write-text", text),
  },

  dialog: {
    open: (options?: unknown) => invokeIpc("dialog:open", options),
    save: (options?: unknown) => invokeIpc("dialog:save", options),
  },

  window: {
    label: () => "main",
    minimize: () => invokeIpc("window:minimize"),
    toggleMaximize: () => invokeIpc("window:toggle-maximize"),
    close: () => invokeIpc("window:close"),
    isMaximized: () => invokeIpc("window:is-maximized"),
    setTitleBarOverlay: (options: { color: string; symbolColor: string }) =>
      invokeIpc("window:set-titlebar-overlay", options),
    onResized: async (handler: () => void | Promise<void>) =>
      listenIpc("app://window-resized", () => {
        void handler();
      }),
  },

  webview: {
    label: () => "main",
    onDragDropEvent: async (handler: (event: { payload: unknown }) => void) => {
      const wrapped = (event: DragEvent) => {
        const transfer = event.dataTransfer;
        const hasFiles = Boolean(transfer && Array.from(transfer.types ?? []).includes("Files"));
        if (hasFiles) {
          if (event.type === "dragenter" || event.type === "dragover") {
            event.preventDefault();
            if (transfer) transfer.dropEffect = "copy";
          } else if (event.type === "drop") {
            event.preventDefault();
          }
        }
        const paths = Array.from(transfer?.files ?? [])
          .map((file) => {
            try {
              return webUtils.getPathForFile(file) || undefined;
            } catch {
              return undefined;
            }
          })
          .filter((path): path is string => Boolean(path));
        handler({ payload: { type: event.type, paths } });
      };
      for (const type of ["dragenter", "dragover", "dragleave", "drop"] as const) {
        document.addEventListener(type, wrapped, true);
      }
      return () => {
        for (const type of ["dragenter", "dragover", "dragleave", "drop"] as const) {
          document.removeEventListener(type, wrapped, true);
        }
      };
    },
  },

  debug: {
    enabled: process.env.APP_DEBUG_UI !== "0",
    toggleDevTools: () => invokeIpc("debug:toggle-devtools"),
    reload: () => invokeIpc("debug:reload"),
    forceReload: () => invokeIpc("debug:force-reload"),
    info: () => invokeIpc("debug:info"),
  },

  events: {
    openNinsorStream: async (handler: (payload: unknown) => void) => {
      let active = true;
      let port: MessagePort | null = null;
      const portWaiter: { resolve?: (received: MessagePort | null) => void } = {};
      const portReady = new Promise<MessagePort | null>((resolve) => {
        portWaiter.resolve = resolve;
      });
      const onPort = (event: Electron.IpcRendererEvent) => {
        const transferred = event.ports?.[0];
        if (!transferred) return;
        port = transferred;
        port.onmessage = (message) => {
          if (!active) return;
          try { handler(message.data); }
          catch (error) { recordBridgeFailure(error); }
        };
        port.onmessageerror = () => recordBridgeFailure(new Error("Pi stream message could not be cloned"));
        port.start();
        portWaiter.resolve?.(transferred);
      };
      ipcRenderer.once("app://pi-stream-port", onPort);
      try {
        await invokeIpc("agent:stream-port");
      } catch (error) {
        ipcRenderer.off("app://pi-stream-port", onPort);
        portWaiter.resolve?.(null);
        throw error;
      }
      if (!port) {
        const waitTimer = setTimeout(() => portWaiter.resolve?.(null), 2_000);
        await portReady;
        clearTimeout(waitTimer);
      }
      if (!port) {
        ipcRenderer.off("app://pi-stream-port", onPort);
        return null;
      }
      return () => {
        active = false;
        if (port) {
          port.onmessage = null;
          port.onmessageerror = null;
          try { port.close(); } catch {   }
          port = null;
        }
      };
    },
    onBridgeStatusChange: (handler: (status: { available: boolean; lastErrorMessage: string | null; hostCore?: { mode: "ok" | "degraded" | "unavailable"; crashes: number; lastReason?: string } }) => void) =>
      listenIpc("electron-bridge-status", (payload) => {
        handler(payload as { available: boolean; lastErrorMessage: string | null; hostCore?: { mode: "ok" | "degraded" | "unavailable"; crashes: number; lastReason?: string } });
      }),
    on: listenIpc,
  },

  agent: createAgentBridge({ invoke: invokeIpc, listen: listenIpc }),

  pi: {
    text: {
      parseFrontmatter: (content: string) =>
        invokeIpc<{ frontmatter: Record<string, unknown>; body: string }>("pi-bridge-text:parse-frontmatter", { content }),
      stripFrontmatter: (content: string) =>
        invokeIpc<string>("pi-bridge-text:strip-frontmatter", { content }),
      truncateHead: (content: string, opts?: { maxLines?: number; maxBytes?: number }) =>
        invokeIpc<string>("pi-bridge-text:truncate-head", { content, ...opts }),
      truncateTail: (content: string, opts?: { maxLines?: number; maxBytes?: number }) =>
        invokeIpc<string>("pi-bridge-text:truncate-tail", { content, ...opts }),
      truncateLine: (content: string, opts?: { maxLines?: number; maxBytes?: number }) =>
        invokeIpc<string>("pi-bridge-text:truncate-line", { content, ...opts }),
      generateDiff: (oldStr: string, newStr: string, opts?: { filePath?: string; context?: number }) =>
        invokeIpc<string>("pi-bridge-text:generate-diff", { oldStr, newStr, ...opts }),
      generatePatch: (oldStr: string, newStr: string, opts?: { filePath?: string; context?: number }) =>
        invokeIpc<string>("pi-bridge-text:generate-patch", { oldStr, newStr, ...opts }),
    },
    image: {
      detectMime: (filePath: string) =>
        invokeIpc<string | null>("pi-bridge-image:detect-mime", { filePath }),
      resize: (bytes: Uint8Array, mimeType: string, opts?: { maxWidth?: number; maxHeight?: number; maxBytes?: number; jpegQuality?: number }) =>
        invokeIpc<unknown>("pi-bridge-image:resize", { bytes: Array.from(bytes), mimeType, ...opts }),
      resizeFile: (filePath: string, opts?: { maxWidth?: number; maxHeight?: number; maxBytes?: number; jpegQuality?: number }) =>
        invokeIpc<unknown>("pi-bridge-image:resize-file", { filePath, ...opts }),
      convertToPng: (base64Data: string, mimeType: string) =>
        invokeIpc<{ data: string; mimeType: string } | null>("pi-bridge-image:convert-to-png", { base64Data, mimeType }),
    },
    skills: {
      load: (opts?: { cwd?: string; agentDir?: string; skillPaths?: string[]; includeDefaults?: boolean }) =>
        invokeIpc<{ skills: unknown[]; diagnostics: unknown[] }>("pi-bridge-skills:load", opts ?? {}),
      loadFromDir: (dir: string, source: string) =>
        invokeIpc<{ skills: unknown[]; diagnostics: unknown[] }>("pi-bridge-skills:load-from-dir", { dir, source }),
      formatForPrompt: (skills: unknown[], fileReadTool?: "read" | "bash") =>
        invokeIpc<string>("pi-bridge-skills:format-for-prompt", { skills, fileReadTool }),
    },
  },

} as const;

contextBridge.exposeInMainWorld("api", api);

ipcRenderer.on("electron-bridge-status", (_event, payload: unknown) => {
  const hostCore = (payload as { hostCore?: unknown } | null)?.hostCore;
  if (!hostCore || typeof hostCore !== "object") return;
  const next = hostCore as { mode?: unknown };
  if (next.mode !== "ok" && next.mode !== "degraded" && next.mode !== "unavailable") return;
  bridgeHealth.hostCore = hostCore as typeof bridgeHealth.hostCore;
});

export type Api = typeof api;
