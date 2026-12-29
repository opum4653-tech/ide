/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";
import { useSessionStore } from "@app/state/sessionStore";

import { invoke } from "@app/platform/electronApi";
import { useLocale } from "@app/locale/client";
import { SkeletonShapeBlock, WorkbenchWatermark } from "@app/primitives";

export interface ArtifactVersion {
  toolCallId: string;
  promptId: string | null;
  tool: string;
  exists: boolean;
  bytes: number;
  capturedAt: number;
}

export interface ArtifactHistoryProps {
  sessionId?: string;
   
  path?: string;
  onToast?: (msg: string) => void;
   
  onRestored?: (path: string) => void;
}

function formatTime(epoch: number): string {
  const d = new Date(epoch);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ArtifactHistory({ sessionId, path, onToast, onRestored }: ArtifactHistoryProps) {
  const locale = useLocale();

  const translateRef = useRef(locale.t);
  translateRef.current = locale.t;
  const t = useCallback((key: string, params?: Record<string, unknown>) => translateRef.current(key, params), []);

  const [versions, setVersions] = useState<ArtifactVersion[]>([]);
  const [selectedAt, setSelectedAt] = useState<number | null>(null);
  const [diff, setDiff] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const artifactVersion = useSessionStore((s) => s.artifactVersion);

  const load = useCallback(async () => {
    if (!sessionId || !path) {
      setVersions([]);
      return;
    }
    setLoading(true);
    try {
      const result = (await invoke("artifacts:history", { sessionId, path })) as { versions: ArtifactVersion[] };
      setVersions(result.versions ?? []);
      setSelectedAt(null);
      setDiff(null);
    } catch (error) {
      onToast?.(t("artifacts.historyFailed", { error: String(error).replace(/^Error:\s*/, "") }));
    } finally {
      setLoading(false);
    }
  }, [sessionId, path, onToast, t]);

  useEffect(() => {
    void load();
  }, [load, artifactVersion]);

  const previewDiff = useCallback(
    async (version: ArtifactVersion) => {
      setSelectedAt(version.capturedAt);
      setDiff(null);
      try {
        const result = (await invoke("artifacts:diff", { path, content: null })) as { patch: string };
        setDiff(result.patch);
      } catch {
        setDiff("");
      }
    },
    [path],
  );

  const restore = useCallback(async () => {
    const version = versions.find((item) => item.capturedAt === selectedAt);
    if (!sessionId || !version?.promptId) {
      onToast?.(t("artifacts.restoreNeedsPrompt"));
      return;
    }
    setRestoring(true);
    try {
      const result = (await invoke("artifacts:restore", { sessionId, promptId: version.promptId })) as {
        restored: number;
        skipped: number;
      };
      onToast?.(t("artifacts.restored", { restored: result.restored ?? 0, skipped: result.skipped ?? 0 }));
      onRestored?.(path ?? "");
      await load();
    } catch (error) {
      onToast?.(t("artifacts.restoreFailed", { error: String(error).replace(/^Error:\s*/, "") }));
    } finally {
      setRestoring(false);
    }
  }, [versions, selectedAt, sessionId, path, onToast, onRestored, load, t]);

  if (!path) return null;

  return (
    <section className="artifacts-history" aria-label={t("artifacts.historyAria")}>
      <header className="artifacts-history__head">
        <span className="artifacts-history__title">{t("artifacts.history")}</span>
        <button type="button" className="artifacts-history__refresh" onClick={() => void load()} disabled={loading}>
          {t("artifacts.refresh")}
        </button>
      </header>
      {loading && versions.length === 0 ? (
        <SkeletonShapeBlock shape="entry-list" count={3} />
      ) : versions.length === 0 ? (
        <div className="artifacts-history__empty">
          <WorkbenchWatermark surface="panel" compact subtitle={t("artifacts.noVersions")} />
        </div>
      ) : (
        <>
          <ol className="artifacts-history__list">
            {versions.map((version) => (
              <li key={`${version.toolCallId}-${version.capturedAt}`}>
                <button
                  type="button"
                  className={
                    "artifacts-history__item" +
                    (version.capturedAt === selectedAt ? " artifacts-history__item--active" : "")
                  }
                  onClick={() => void previewDiff(version)}
                  aria-pressed={version.capturedAt === selectedAt}
                >
                  <span className="artifacts-history__time">{formatTime(version.capturedAt)}</span>
                  <span className="artifacts-history__tool">{version.tool}</span>
                  <span className="artifacts-history__size">
                    {version.exists ? `${version.bytes} B` : t("artifacts.deletedState")}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <div className="artifacts-history__actions">
            <button
              type="button"
              className="artifacts-history__restore"
              disabled={!selectedAt || restoring}
              onClick={() => void restore()}
            >
              {restoring ? t("artifacts.restoring") : t("artifacts.restore")}
            </button>
          </div>
          {selectedAt !== null && diff !== null && (
            <pre className="artifacts-history__diff" aria-label={t("artifacts.diffAria")}>
              {diff || t("artifacts.noDiff")}
            </pre>
          )}
        </>
      )}
    </section>
  );
}
