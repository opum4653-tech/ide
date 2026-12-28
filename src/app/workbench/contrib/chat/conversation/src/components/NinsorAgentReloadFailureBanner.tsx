/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { reloadNinsorExtensions } from "@app/contract/ninsorAgentClient";
import { getRendererPluginRuntime } from "@/lib/runtime/rendererPluginRuntime";

export interface NinsorAgentReloadFailureState {
  reason: string;
  error: string;
  generation?: number;
}

export function NinsorAgentReloadFailureBanner() {
  const [failure, setFailure] = useState<NinsorAgentReloadFailureState | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  useEffect(() => {
    const events = getRendererPluginRuntime()?.events;
    if (!events || typeof events.on !== "function") {

      return undefined;
    }
    const offFailure = events.on("renderer/pi-reload-failed", (payload) => {
      const next = payload as NinsorAgentReloadFailureState;
      setFailure({ reason: next.reason, error: next.error, generation: next.generation });
      setRetryError(null);
      setRetrying(false);
    });
    const clear = () => {
      setFailure(null);
      setRetryError(null);
      setRetrying(false);
    };
    const offReloaded = events.on("profile/reloaded", clear);
    const offExtensions = events.on("pi/extensions-reloaded", clear);
    return () => { offFailure(); offReloaded(); offExtensions(); };
  }, []);

  if (!failure) return null;

  const retry = async () => {
    if (retrying) return;
    setRetrying(true);
    setRetryError(null);
    try {
      await reloadNinsorExtensions();
      setFailure(null);
    } catch (error) {
      setRetryError(String(error));
      setRetrying(false);
    }
  };

  return (
    <div
      className="pi-reload-failure"
      role="alert"
      aria-live="assertive"
      data-testid="pi-reload-failure"
    >
      <div className="pi-reload-failure__body">
        <strong>Pi runtime reload failed</strong>
        <span id="pi-reload-failure-message">{retryError ?? failure.error}</span>
      </div>
      <button
        type="button"
        onClick={() => void retry()}
        disabled={retrying}
        aria-busy={retrying}
        aria-describedby="pi-reload-failure-message"
        data-testid="pi-reload-retry"
      >
        {retrying ? "Retrying…" : "Retry"}
      </button>
    </div>
  );
}
