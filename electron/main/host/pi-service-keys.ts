 











export const PI_SERVICE_KEYS = [
  "mcpClient",
  "webSearch",
  "permission",
  "memory",
  "team",
  "plan",
  "task",
  "automation",
  "folder-trust",
  "notification",
  "sessions",
  "fsLocal",
  "lens",
  "simplify",
  "hashline",
  "worktree",
] as const;

export type ServiceKey = (typeof PI_SERVICE_KEYS)[number];

export type ServiceKeyResolver = (key: ServiceKey) => unknown;

export function isServiceKey(value: string): value is ServiceKey {
  return (PI_SERVICE_KEYS as readonly string[]).includes(value);
}
