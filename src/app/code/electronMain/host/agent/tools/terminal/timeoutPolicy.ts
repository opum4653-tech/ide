/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *
 *  Adaptive terminal foreground timeout policy adapted from OpenHands Tools (MIT License).
 *--------------------------------------------------------------------------------------------*/

const IDLE_TIMEOUT_ENV_KEY = "APP_RUNTIME_IDLE_TIMEOUT_SECONDS";
const MAX_FOREGROUND_TIMEOUT_RATIO = 0.9;

export function getRuntimeIdleTimeoutSeconds(
  env: NodeJS.ProcessEnv = process.env,
): number | null {
  const raw = env[IDLE_TIMEOUT_ENV_KEY];
  if (!raw || !raw.trim()) return null;
  const parsed = Number(raw.trim());
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function getMaxForegroundTimeoutSeconds(
  idleTimeoutSeconds: number | null = getRuntimeIdleTimeoutSeconds(),
): number | null {
  if (idleTimeoutSeconds === null) return null;
  return idleTimeoutSeconds * MAX_FOREGROUND_TIMEOUT_RATIO;
}

export function checkForegroundTimeoutPolicy(params: {
  command: string;
  isInput?: boolean;
  timeoutSeconds?: number | null;
  idleTimeoutSeconds?: number | null;
}): string | null {
  if (params.isInput || !params.command.trim() || params.timeoutSeconds == null) {
    return null;
  }
  const idleTimeout =
    params.idleTimeoutSeconds === undefined ? getRuntimeIdleTimeoutSeconds() : params.idleTimeoutSeconds;
  const maxTimeout = getMaxForegroundTimeoutSeconds(idleTimeout);
  if (idleTimeout === null || maxTimeout === null || params.timeoutSeconds <= maxTimeout) {
    return null;
  }
  const ratioPct = Math.round(MAX_FOREGROUND_TIMEOUT_RATIO * 100);
  return (
    `Refusing foreground command with timeout=${params.timeoutSeconds}s. ` +
    `Runtime idle threshold is ${idleTimeout}s, capping foreground timeouts at ${ratioPct}% (${maxTimeout}s). ` +
    `Use a shorter timeout or run in background and poll output.`
  );
}
