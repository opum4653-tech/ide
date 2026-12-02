/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";

import { invoke } from "@ninide/platform/electron-api";

export interface GitStatusEntry {
   
  x: string;
   
  y: string;
  path: string;
  origPath?: string;
}

export interface GitStatusState {
  isRepo: boolean;
  branch: string;
  entries: GitStatusEntry[];
}

export interface UseGitStatusResult {
  status: GitStatusState | null;
   
  loading: boolean;
   
  error: string | null;
  reload: () => Promise<void>;
}

export function useGitStatus(cwd: string | undefined, enabled: boolean): UseGitStatusResult {
  const [status, setStatus] = useState<GitStatusState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!enabled || !cwd) return;
    setLoading(true);
    try {
      const result = (await invoke("git:status", { cwd })) as GitStatusState;
      setStatus(result);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [cwd, enabled]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { status, loading, error, reload };
}
