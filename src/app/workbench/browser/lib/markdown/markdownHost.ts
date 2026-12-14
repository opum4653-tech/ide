/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from "@app/nls";
import { invoke, save } from "@app/platform/electron-api";
import type { MarkdownConfig, PathType } from "@app/ui-markdown/components/types";

export type MarkdownHostOptions = {
  cwd?: string;
  sessionId?: string | null;
  onToast?: (msg: string) => void;
};

type PathStat = {
  path: string;
  exists: boolean;
  kind: string;
  absolute: string;
};

function joinPath(cwd: string, relative: string): string {
  const sep = cwd.includes("\\") && !cwd.includes("/") ? "\\" : "/";
  const base = cwd.endsWith("/") || cwd.endsWith("\\") ? cwd : `${cwd}${sep}`;
   
  if (/^(?:[a-zA-Z]:[\\/]|[\\/])/.test(relative)) return relative;
  return `${base}${relative.replace(/^\.[\\/]/, "")}`;
}

export async function openLocalPath(
  path: string,
  opts: { cwd?: string; type?: PathType; onToast?: (msg: string) => void },
): Promise<void> {
  const { cwd, type, onToast: toast } = opts;
  if (!cwd && !path.match(/^(?:[a-zA-Z]:[\\/]|[\\/])/)) {
    toast?.(localize("markdownHost.noWorkspaceRelPath", "No workspace open; cannot open relative path"));
    return;
  }
  try {
    if (type === "directory") {
      await invoke("shellfs:open-path", { path, cwd: cwd ?? null });
      return;
    }
    try {
      await invoke("shellfs:reveal", { path, cwd: cwd ?? null });
    } catch {
      await invoke("shellfs:open-path", { path, cwd: cwd ?? null });
    }
  } catch (e) {
    toast?.(String(e).replace(/^Error:\s*/, ""));
  }
}

export function createMarkdownHostConfig(
  opts: MarkdownHostOptions,
): MarkdownConfig {
  const { cwd, sessionId, onToast } = opts;
  const toast = (msg: string) => onToast?.(msg);

  const pathClickHandler: MarkdownConfig["pathClickHandler"] = {
    onPathClick: (path, type, range) => {
      void (async () => {
        await openLocalPath(path, { cwd, type, onToast: toast });
        if (range?.start) {
          toast(
            localize("markdownHost.openedAtLine", "Opened {0} (L{1}{2})", path, range.start, range.end ? `–${range.end}` : ""),
          );
        }
      })();
    },
  };

  const resolveCode: MarkdownConfig["resolveCode"] = async (
    _requestId,
    code,
  ) => {
    const pure = code.replace(/#L\d+(?:-L\d+)?$/, "");
     
    if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(pure)) {
      return "symbol";
    }
    try {
      const stat = await invoke<PathStat>("shellfs:stat", {
        path: pure,
        cwd: cwd?.trim() ? cwd : null,
      });
      if (!stat.exists) return "unknown";
      if (stat.kind === "directory") return "directory";
      if (stat.kind === "file") return "file";
      return "unknown";
    } catch {
      return "unknown";
    }
  };

  const openCodeLink: MarkdownConfig["openCodeLink"] = (
    _requestId,
    code,
    type,
  ) => {
    pathClickHandler?.onPathClick(code.replace(/#L\d+(?:-L\d+)?$/, ""), type);
  };

  const onLinkClick: MarkdownConfig["onLinkClick"] = ({ href, event }) => {
    if (!href) return;

    if (/^https?:\/\//i.test(href) || /^mailto:/i.test(href)) {
      event.preventDefault();
      void invoke("open_url", { url: href }).catch((e) =>
        toast(String(e).replace(/^Error:\s*/, "")),
      );
      return false;
    }
    return;
  };

  const onDownloadMermaid: MarkdownConfig["onDownloadMermaid"] = (svg) => {
    void (async () => {
      if (!cwd) {
        toast(localize("markdownHost.noWorkspaceDiagram", "No workspace open; cannot save diagram"));
        return;
      }
      try {
        const target = await save({
          defaultPath: joinPath(cwd, "diagram.svg"),
          filters: [{ name: "SVG", extensions: ["svg"] }],
        });
        if (!target) return;
        const written = await invoke<string>("shellfs:write-text", {
          path: target,
          content: svg,
          workspaceRoot: cwd,
        });
        toast(localize("markdownHost.diagramSaved", "Saved to {0}", written));
      } catch (e) {
        toast(String(e).replace(/^Error:\s*/, ""));
      }
    })();
  };

  return {
    cwd,
    requestId: sessionId ?? undefined,
    pathClickHandler,
    resolveCode,
    openCodeLink,
    onLinkClick,
    onDownloadMermaid,
  };
}

export function pathStatToType(kind: string): PathType {
  if (kind === "file") return "file";
  if (kind === "directory") return "directory";
  return "unknown";
}
