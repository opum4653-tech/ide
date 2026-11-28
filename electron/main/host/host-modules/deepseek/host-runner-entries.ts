 

























import type { PluginEntryOptions } from "@ninide/plugin-host";
import { normalizeDeepSeekRuntimeEntry } from "./normalize-entry";

 











const BASE_HOST_RUNNER_ENTRIES: ReadonlyArray<PluginEntryOptions> = [
  { id: "ninide-dsh-llm", name: "@deepseek-ai/dsh-llm" },
  { id: "ninide-dsh-settings", name: "@deepseek-ai/dsh-settings-file" },
  { id: "ninide-dsh-credentials", name: "@deepseek-ai/dsh-credentials-local" },
  { id: "ninide-dsh-session", name: "@deepseek-ai/dsh-session" },
  { id: "ninide-dsh-workspace", name: "@deepseek-ai/dsh-workspace" },
  { id: "ninide-dsh-typert", name: "@deepseek-ai/dsh-typert-registry" },
  { id: "ninide-dsh-typert-loader", name: "@deepseek-ai/dsh-typert-loader" },
  { id: "ninide-dsh-api-gateway", name: "@deepseek-ai/dsh-api-gateway" },
  { id: "ninide-dsh-client-connection", name: "@deepseek-ai/dsh-client-connection" },
  { id: "ninide-dsh-agent", name: "@deepseek-ai/dsh-agent" },
  { id: "ninide-dsh-agent-loop", name: "@deepseek-ai/dsh-agent-loop" },
  { id: "ninide-dsh-agent-instructions", name: "@deepseek-ai/dsh-agent-instructions", config: { maxBytes: 128 * 1024, maxSourceBytes: 1024 * 1024 } },
  { id: "ninide-dsh-agent-presets", name: "@deepseek-ai/dsh-agent-presets" },
  { id: "ninide-dsh-agent-default-model", name: "@deepseek-ai/dsh-agent-default-model", config: { provider: "pi", model: "" } },
  { id: "ninide-dsh-session-persistence", name: "@deepseek-ai/dsh-session-persistence-jsonl" },
  { id: "ninide-dsh-session-query", name: "@deepseek-ai/dsh-session-query" },
  { id: "ninide-dsh-plan-mode", name: "@deepseek-ai/dsh-plan-mode", config: { section: "Use plan mode for complex multi-step work; present a complete plan before execution." } },
  { id: "ninide-dsh-commands", name: "@deepseek-ai/dsh-commands" },
  { id: "ninide-dsh-goal", name: "@deepseek-ai/dsh-goal" },
  { id: "ninide-dsh-file-reference", name: "@deepseek-ai/dsh-file-reference" },
  { id: "ninide-dsh-plugin-inventory", name: "@deepseek-ai/dsh-host-plugin-inventory" },
  { id: "ninide-dsh-message-feedback", name: "@deepseek-ai/dsh-message-feedback" },
  { id: "ninide-dsh-session-reference", name: "@deepseek-ai/dsh-session-reference" },
   
   
  { id: "ninide-dsh-user-questions", name: "@deepseek-ai/dsh-user-questions" },
  { id: "ninide-dsh-user-approval", name: "@deepseek-ai/dsh-user-approval" },
   
   
   
   
   
  { id: "ninide-dsh-tool-bash", name: "@deepseek-ai/dsh-tool-bash" },
  { id: "ninide-dsh-tool-fs", name: "@deepseek-ai/dsh-tool-fs" },
  { id: "ninide-dsh-tool-fs-search", name: "@deepseek-ai/dsh-tool-fs-search" },
  { id: "ninide-dsh-tool-subagent", name: "@deepseek-ai/dsh-tool-subagent" },
  { id: "ninide-dsh-tool-jobs", name: "@deepseek-ai/dsh-tool-jobs", inject: [] as readonly string[] },
  { id: "ninide-dsh-terminal", name: "@deepseek-ai/dsh-terminal" },
  { id: "ninide-dsh-terminal-bash", name: "@deepseek-ai/dsh-terminal-bash" },
  { id: "ninide-dsh-tool-terminal", name: "@deepseek-ai/dsh-tool-terminal" },
  { id: "ninide-dsh-tool-todo", name: "@deepseek-ai/dsh-tool-todo", config: { allowParallelInProgress: false } },
  { id: "ninide-dsh-tool-session-query", name: "@deepseek-ai/dsh-tool-session-query" },
  { id: "ninide-dsh-tool-goal", name: "@deepseek-ai/dsh-tool-goal" },
  { id: "ninide-dsh-tool-web", name: "@deepseek-ai/dsh-tool-web", config: { search: true, fetch: true } },
  { id: "ninide-dsh-tool-editor", name: "@deepseek-ai/dsh-tool-str-replace-editor" },
  { id: "ninide-dsh-skill", name: "@deepseek-ai/dsh-skill" },
  { id: "ninide-dsh-tool-skill", name: "@deepseek-ai/dsh-tool-skill" },
  { id: "ninide-dsh-tool-workflow", name: "@deepseek-ai/dsh-tool-workflow", config: { maxTotalAgents: 32, maxResultChars: 50000 } },
  { id: "ninide-dsh-web", name: "@deepseek-ai/dsh-web" },
] as const;

 
export function baseHostRunnerEntries(): readonly PluginEntryOptions[] {
  return BASE_HOST_RUNNER_ENTRIES;
}

 








export function composeHostRunnerEntries(
  baseProfileEntries: readonly PluginEntryOptions[] = [],
  profileBundleEntries: readonly PluginEntryOptions[] = [],
  coreCapabilityEntries: readonly PluginEntryOptions[] = [],
): PluginEntryOptions[] {
  return [
    ...baseProfileEntries,
    ...BASE_HOST_RUNNER_ENTRIES,
    ...coreCapabilityEntries,
    ...profileBundleEntries,
  ].map((entry) => normalizeDeepSeekRuntimeEntry(entry));
}
