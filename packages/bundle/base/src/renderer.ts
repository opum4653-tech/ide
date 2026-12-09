/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { RendererPluginProfile } from "@app/renderer-host";

export {
  appRendererPluginIndex,
  rendererComposerPlugin,
  rendererSidebarPlugin,
} from "./rendererPlugins";

export const appRendererEntries: RendererPluginProfile["entries"] = [
  { id: "app-renderer-sidebar", name: "app-renderer-sidebar" },
  { id: "app-renderer-composer", name: "app-renderer-composer" },
];

export const appDeepSeekRendererEntries: RendererPluginProfile["entries"] = [
  { id: "app-dsh-client-ui-slots", name: "@deepseek-ai/dsh-client-ui-slots/client" },
  { id: "app-dsh-client-locale", name: "@deepseek-ai/dsh-client-locale/client" },
  { id: "app-dsh-client-connection", name: "@deepseek-ai/dsh-client-connection/client" },
  { id: "app-dsh-client-runtime", name: "@deepseek-ai/dsh-client-runtime/client", inject: ["connection"] },
  { id: "app-dsh-client-ui-commands", name: "@deepseek-ai/dsh-client-ui-commands/client", inject: ["connection"] },
  { id: "app-dsh-api-remotes", name: "@deepseek-ai/dsh-api-remotes/client", inject: ["connection"] },
  { id: "app-dsh-client-ui-layout", name: "@deepseek-ai/dsh-client-ui-layout/client", inject: ["slots", "theme"] },
  { id: "app-dsh-client-ui-theme", name: "@deepseek-ai/dsh-client-ui-theme/client", inject: ["connection", "locale"] },
  { id: "app-dsh-client-ui-renderer", name: "@deepseek-ai/dsh-client-ui-renderer/client", inject: ["slots"] },
  { id: "app-dsh-client-ui-conversation", name: "@deepseek-ai/dsh-client-ui-conversation/client", inject: ["slots", "layout"] },
  { id: "app-dsh-client-ui-sidebar", name: "@deepseek-ai/dsh-client-ui-sidebar/client", inject: ["slots", "layout"] },
  { id: "app-dsh-client-ui-workspace", name: "@deepseek-ai/dsh-client-ui-workspace/client", inject: ["slots", "connection", "sessions", "workspaces"] },
  { id: "app-dsh-client-ui-brand-official", name: "@deepseek-ai/dsh-client-ui-brand-official/client", inject: ["slots"] },
  { id: "app-dsh-client-ui-attachment", name: "@deepseek-ai/dsh-client-ui-attachment/client", inject: ["slots"] },
  { id: "app-dsh-client-ui-deliverables", name: "@deepseek-ai/dsh-client-ui-deliverables/client", inject: ["slots", "locale"] },
  { id: "app-dsh-client-ui-input-trigger", name: "@deepseek-ai/dsh-client-ui-input-trigger/client", inject: ["slots", "sessions", "locale"] },
  { id: "app-dsh-client-ui-message-feedback", name: "@deepseek-ai/dsh-client-ui-message-feedback/client", inject: ["slots", "locale"] },
  { id: "app-dsh-client-ui-subagent", name: "@deepseek-ai/dsh-client-ui-subagent/client", inject: ["slots", "sessions", "locale"] },
  { id: "app-dsh-client-ui-user-questions", name: "@deepseek-ai/dsh-client-ui-user-questions/client", inject: ["slots", "locale"] },
  { id: "app-dsh-client-ui-trajectory", name: "@deepseek-ai/dsh-client-ui-trajectory/client", inject: ["slots", "locale"] },
  { id: "app-dsh-client-ui-agent-preset", name: "@deepseek-ai/dsh-client-ui-agent-preset/client", inject: ["slots", "locale", "connection", "remote", "settingsScope"] },
  { id: "app-dsh-client-ui-settings-plugins", name: "@deepseek-ai/dsh-client-ui-settings-plugins/client", inject: ["slots", "locale", "connection", "remote", "settingsScope"] },
  { id: "app-dsh-client-ui-settings-plugin-inventory", name: "@deepseek-ai/dsh-client-ui-settings-plugin-inventory/client", inject: ["slots", "locale", "remote"] },
  { id: "app-dsh-client-ui-permission-presets", name: "@deepseek-ai/dsh-client-ui-permission-presets/client", inject: ["slots", "locale", "connection", "remote", "settingsScope"] },
  { id: "app-dsh-client-ui-directory-picker-native", name: "@deepseek-ai/dsh-client-ui-directory-picker-native/client", inject: ["slots", "workspaces"] },
  { id: "app-dsh-client-ui-directory-picker-browse", name: "@deepseek-ai/dsh-client-ui-directory-picker-browse/client", inject: ["slots", "workspaces", "locale"] },
  { id: "app-dsh-client-ui-model-selection", name: "@deepseek-ai/dsh-client-ui-model-selection/client", inject: ["commandUi", "connection"] },
  { id: "app-dsh-client-ui-goal", name: "@deepseek-ai/dsh-client-ui-goal/client", inject: ["slots", "locale"] },
  { id: "app-dsh-client-ui-skill", name: "@deepseek-ai/dsh-client-ui-skill/client", inject: ["slots", "locale"] },
  { id: "app-dsh-client-ui-jobs", name: "@deepseek-ai/dsh-client-ui-jobs/client", inject: ["slots", "locale"] },
  { id: "app-dsh-client-ui-workflow-run", name: "@deepseek-ai/dsh-client-ui-workflow-run/client", inject: ["slots", "locale"] },
  { id: "app-dsh-client-ui-settings", name: "@deepseek-ai/dsh-client-ui-settings/client", inject: ["connection", "remote"] },
  { id: "app-dsh-client-ui-settings-general", name: "@deepseek-ai/dsh-client-ui-settings-general/client", inject: ["slots"] },
  { id: "app-dsh-client-ui-settings-models", name: "@deepseek-ai/dsh-client-ui-settings-models/client", inject: ["slots", "connection"] },
];

export function createAppRendererProfile(
  entries: RendererPluginProfile["entries"] = appRendererEntries,
  patches: NonNullable<RendererPluginProfile["patches"]> = [],
): RendererPluginProfile {
  return { entries: [...entries], patches };
}
