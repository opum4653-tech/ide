/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { invoke } from "@app/platform/electron-api";
import { useLiveStatusStore } from "@app/ui-state/live-status-store";

export function useTrustStatus(cwd?: string): boolean {
  const [cwdTrusted, setCwdTrusted] = useState(false);
  const folderTrustVersion = useLiveStatusStore((s) => s.folderTrustVersion);
  const liveTrusted = useLiveStatusStore((s) => (cwd ? s.folderTrustByCwd[cwd] : undefined));

  useEffect(() => {
    if (typeof liveTrusted === "boolean") {
      setCwdTrusted(liveTrusted);
    }
  }, [liveTrusted]);

  useEffect(() => {
    let cancelled = false;
    if (!cwd) {
      setCwdTrusted(false);
      return;
    }

    const query = () =>
      invoke("folder-trust:is-trusted", cwd)
        .then((trusted) => {
          const ok = Boolean(trusted);
          if (!cancelled) {
            setCwdTrusted(ok);
            useLiveStatusStore.getState().setFolderTrust(cwd, ok);
          }
        })
        .catch(() => undefined);

    void query();
    const onTrustChanged = () => {
      void query();
    };
    window.addEventListener("app:folder-trust-changed", onTrustChanged);
    return () => {
      cancelled = true;
      window.removeEventListener("app:folder-trust-changed", onTrustChanged);
    };
  }, [cwd, folderTrustVersion]);

  return cwdTrusted;
}
