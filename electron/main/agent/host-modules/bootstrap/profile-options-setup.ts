 




















import {
  bootstrapProfileOptions as bootstrapProfileOptionsImpl,
  resolveProfileOptions as resolveProfileOptionsImpl,
} from "./profile-options";
import {
  ensureNinIDEProfile as ensureNinIDEProfileImpl,
  type NinIDEProfileOptions,
} from "@ninide/plugin-host";
import { type ResolvedProfileOptions } from "./profile-options";

 






export interface ProfileOptionsSetupDeps {
  env?: NodeJS.ProcessEnv;
}

 



export interface ProfileOptionsSetupResult {
  resolvedProfile: ResolvedProfileOptions;
  profileOptions: NinIDEProfileOptions | null;
}

 















export async function setupProfileOptions(deps: ProfileOptionsSetupDeps = {}): Promise<ProfileOptionsSetupResult> {
  const env = deps.env ?? process.env;
  const resolvedProfile = resolveProfileOptionsImpl(env);
  const profileOptions = bootstrapProfileOptionsImpl(env);
  await ensureNinIDEProfileImpl(profileOptions);
  return { resolvedProfile, profileOptions };
}
