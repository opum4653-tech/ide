 





















import { join } from "node:path";

import { piHome } from "../_host-paths";

 










export function normalizeDeepSeekRuntimeEntry<
  T extends { id: string; name: string; config?: unknown },
>(entry: T): T {
  if (
    entry.name === "@deepseek-ai/cordis-plugin-hmr" &&
    (!entry.config || typeof entry.config !== "object" || !("root" in entry.config))
  ) {
    return { ...entry, config: { root: ["."] } };
  }
  if (
    entry.name === "@deepseek-ai/dsh-session-persistence-jsonl" &&
    (!entry.config || typeof entry.config !== "object" || !("root" in entry.config))
  ) {
    return { ...entry, config: { root: join(piHome(), "sessions") } };
  }
  if (
    (entry.id === "tool-fs-search" || entry.id === "ninide-dsh-tool-fs-search") &&
    (!entry.config || typeof entry.config !== "object" || !("sampleOverCapGlobResults" in entry.config))
  ) {
    return { ...entry, config: { sampleOverCapGlobResults: false } };
  }
  if (
    (entry.id === "agent-default-model" || entry.id === "ninide-dsh-agent-default-model") &&
    (!entry.config ||
      typeof entry.config !== "object" ||
      typeof (entry.config as { provider?: unknown }).provider !== "string" ||
      !(entry.config as { model?: unknown }).model ||
      typeof (entry.config as { model?: unknown }).model !== "string")
  ) {
    return { ...entry, config: { provider: "pi", model: "default" } };
  }
  if (
    (entry.id === "tool-subagent" || entry.id === "ninide-dsh-tool-subagent") &&
    (!entry.config ||
      typeof entry.config !== "object" ||
      typeof (entry.config as { provider?: unknown }).provider !== "string")
  ) {
    return {
      ...entry,
      config: { provider: "spawn", toolName: "subagent", backgroundMode: "continuable" },
    };
  }
  return entry;
}
