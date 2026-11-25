 




















import { createRequire } from "node:module";

export type FilesystemCapabilityPolicy = {
  allowed: boolean;
  reason: string;
  source: "env" | "manifest" | "default";
};

export const DEFAULT_FILESYSTEM_POLICY = "disabled-by-policy";

interface FsPolicyHelper {
  evaluateFilesystemCapabilityPolicy: (
    overrides: { env?: NodeJS.ProcessEnv; manifestPolicy?: string },
  ) => FilesystemCapabilityPolicy;
}

const requireHelper = createRequire(import.meta.url);

 





export function evaluateFilesystemCapabilityPolicy(
  overrides: { env?: NodeJS.ProcessEnv; manifestPolicy?: string } = {},
): FilesystemCapabilityPolicy {
  const helper = requireHelper("../../../../../evals/node/_filesystem-capability-policy.mjs") as FsPolicyHelper;
  return helper.evaluateFilesystemCapabilityPolicy(overrides);
}
