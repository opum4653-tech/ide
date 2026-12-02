/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { RendererPluginProfile } from "@ninide/renderer-host";

export {
  ninIDERendererPluginIndex,
  rendererComposerPlugin,
  rendererSidebarPlugin,
} from "./rendererPlugins";

export const ninIDERendererEntries: RendererPluginProfile["entries"] = [
  { id: "ninide-renderer-sidebar", name: "ninide-renderer-sidebar" },
  { id: "ninide-renderer-composer", name: "ninide-renderer-composer" },
];

export const ninIDEDeepSeekRendererEntries: RendererPluginProfile["entries"] = [
  { id: "ninide-dsh-client-ui-slots", name: "@deepseek-ai/dsh-client-ui-slots/client" },
  { id: "ninide-dsh-client-locale", name: "@deepseek-ai/dsh-client-locale/client" },
  { id: "ninide-dsh-client-connection", name: "@deepseek-ai/dsh-client-connection/client" },
  { id: "ninide-dsh-client-runtime", name: "@deepseek-ai/dsh-client-runtime/client", inject: ["connection"] },
  { id: "ninide-dsh-client-ui-commands", name: "@deepseek-ai/dsh-client-ui-commands/client", inject: ["connection"] },
  { id: "ninide-dsh-api-remotes", name: "@deepseek-ai/dsh-api-remotes/client", inject: ["connection"] },
  { id: "ninide-dsh-client-ui-layout", name: "@deepseek-ai/dsh-client-ui-layout/client", inject: ["slots", "theme"] },
  { id: "ninide-dsh-client-ui-theme", name: "@deepseek-ai/dsh-client-ui-theme/client", inject: ["connection", "locale"] },
  { id: "ninide-dsh-client-ui-renderer", name: "@deepseek-ai/dsh-client-ui-renderer/client", inject: ["slots"] },
  { id: "ninide-dsh-client-ui-conversation", name: "@deepseek-ai/dsh-client-ui-conversation/client", inject: ["slots", "layout"] },
  { id: "ninide-dsh-client-ui-sidebar", name: "@deepseek-ai/dsh-client-ui-sidebar/client", inject: ["slots", "layout"] },
  { id: "ninide-dsh-client-ui-workspace", name: "@deepseek-ai/dsh-client-ui-workspace/client", inject: ["slots", "connection", "sessions", "workspaces"] },
  { id: "ninide-dsh-client-ui-brand-official", name: "@deepseek-ai/dsh-client-ui-brand-official/client", inject: ["slots"] },
  { id: "ninide-dsh-client-ui-attachment", name: "@deepseek-ai/dsh-client-ui-attachment/client", inject: ["slots"] },
  { id: "ninide-dsh-client-ui-deliverables", name: "@deepseek-ai/dsh-client-ui-deliverables/client", inject: ["slots", "locale"] },
  { id: "ninide-dsh-client-ui-input-trigger", name: "@deepseek-ai/dsh-client-ui-input-trigger/client", inject: ["slots", "sessions", "locale"] },
  { id: "ninide-dsh-client-ui-message-feedback", name: "@deepseek-ai/dsh-client-ui-message-feedback/client", inject: ["slots", "locale"] },
  { id: "ninide-dsh-client-ui-subagent", name: "@deepseek-ai/dsh-client-ui-subagent/client", inject: ["slots", "sessions", "locale"] },
  { id: "ninide-dsh-client-ui-user-questions", name: "@deepseek-ai/dsh-client-ui-user-questions/client", inject: ["slots", "locale"] },
  { id: "ninide-dsh-client-ui-trajectory", name: "@deepseek-ai/dsh-client-ui-trajectory/client", inject: ["slots", "locale"] },
  { id: "ninide-dsh-client-ui-agent-preset", name: "@deepseek-ai/dsh-client-ui-agent-preset/client", inject: ["slots", "locale", "connection", "remote", "settingsScope"] },
  { id: "ninide-dsh-client-ui-settings-plugins", name: "@deepseek-ai/dsh-client-ui-settings-plugins/client", inject: ["slots", "locale", "connection", "remote", "settingsScope"] },
  { id: "ninide-dsh-client-ui-settings-plugin-inventory", name: "@deepseek-ai/dsh-client-ui-settings-plugin-inventory/client", inject: ["slots", "locale", "remote"] },
  { id: "ninide-dsh-client-ui-permission-presets", name: "@deepseek-ai/dsh-client-ui-permission-presets/client", inject: ["slots", "locale", "connection", "remote", "settingsScope"] },
  { id: "ninide-dsh-client-ui-directory-picker-native", name: "@deepseek-ai/dsh-client-ui-directory-picker-native/client", inject: ["slots", "workspaces"] },
  { id: "ninide-dsh-client-ui-directory-picker-browse", name: "@deepseek-ai/dsh-client-ui-directory-picker-browse/client", inject: ["slots", "workspaces", "locale"] },
  { id: "ninide-dsh-client-ui-model-selection", name: "@deepseek-ai/dsh-client-ui-model-selection/client", inject: ["commandUi", "connection"] },
  { id: "ninide-dsh-client-ui-goal", name: "@deepseek-ai/dsh-client-ui-goal/client", inject: ["slots", "locale"] },
  { id: "ninide-dsh-client-ui-skill", name: "@deepseek-ai/dsh-client-ui-skill/client", inject: ["slots", "locale"] },
  { id: "ninide-dsh-client-ui-jobs", name: "@deepseek-ai/dsh-client-ui-jobs/client", inject: ["slots", "locale"] },
  { id: "ninide-dsh-client-ui-workflow-run", name: "@deepseek-ai/dsh-client-ui-workflow-run/client", inject: ["slots", "locale"] },
  { id: "ninide-dsh-client-ui-settings", name: "@deepseek-ai/dsh-client-ui-settings/client", inject: ["connection", "remote"] },
  { id: "ninide-dsh-client-ui-settings-general", name: "@deepseek-ai/dsh-client-ui-settings-general/client", inject: ["slots"] },
  { id: "ninide-dsh-client-ui-settings-models", name: "@deepseek-ai/dsh-client-ui-settings-models/client", inject: ["slots", "connection"] },
];

export function createNinIDERendererProfile(
  entries: RendererPluginProfile["entries"] = ninIDERendererEntries,
  patches: NonNullable<RendererPluginProfile["patches"]> = [],
): RendererPluginProfile {
  return { entries: [...entries], patches };
}
