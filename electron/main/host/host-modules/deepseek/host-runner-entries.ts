 

























import type { PluginEntryOptions } from "@ninide/plugin-host";
import { normalizeDeepSeekRuntimeEntry } from "./normalize-entry";

 











const BASE_HOST_RUNNER_ENTRIES: ReadonlyArray<PluginEntryOptions> = [];

 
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
