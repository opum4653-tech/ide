/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";

import { invoke } from "@app/platform/electron-api";
import { useLiveStatusStore } from "@app/ui-state/live-status-store";
import { useSessionStore } from "@app/ui-state/session-store";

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
  const gitVersion = useLiveStatusStore((s) => s.gitVersion);
  const fsVersion = useLiveStatusStore((s) => s.fsVersion);
  const artifactVersion = useSessionStore((s) => s.artifactVersion);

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
  }, [reload, gitVersion, fsVersion, artifactVersion]);

  return { status, loading, error, reload };
}
