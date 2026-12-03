/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from "@ninide/nls";
import { invoke } from "@ninide/platform/electron-api";
import { ask, save } from "@ninide/platform/electron-api";
import type { MarkdownConfig, PathType } from "@ninide/ui-markdown/components/types";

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

function linePreview(code: string, maxLines = 8): string {
  const lines = code.split(/\r?\n/);
  const head = lines.slice(0, maxLines).join("\n");
  if (lines.length > maxLines) {
    return `${head}\n${localize("markdownHost.moreLines", "... {0} lines total", lines.length)}`;
  }
  return head;
}

function joinPath(cwd: string, relative: string): string {
  const sep = cwd.includes("\\") && !cwd.includes("/") ? "\\" : "/";
  const base = cwd.endsWith("/") || cwd.endsWith("\\") ? cwd : `${cwd}${sep}`;
   
  if (/^(?:[a-zA-Z]:[\\/]|[\\/])/.test(relative)) return relative;
  return `${base}${relative.replace(/^\.[\\/]/, "")}`;
}

function defaultSnippetName(language: string): string {
  const ext =
    language === "typescript" || language === "ts"
      ? "ts"
      : language === "javascript" || language === "js"
        ? "js"
        : language === "python" || language === "py"
          ? "py"
          : language === "rust" || language === "rs"
            ? "rs"
            : language === "json"
              ? "json"
              : language === "markdown" || language === "md"
                ? "md"
                : language === "css"
                  ? "css"
                  : language === "html"
                    ? "html"
                    : language === "tsx"
                      ? "tsx"
                      : language === "jsx"
                        ? "jsx"
                        : "txt";
  return `snippet.${ext}`;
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

  const onApplyCode: MarkdownConfig["onApplyCode"] = (
    code,
    language,
    preferredPath,
  ) => {
    void (async () => {
      if (!cwd) {
        toast(localize("markdownHost.noWorkspaceApply", "No workspace open; cannot apply code to file"));
        return;
      }

      let target: string | null = null;

      if (preferredPath && preferredPath.trim()) {
        const resolved = joinPath(cwd, preferredPath.trim());
        const preview = linePreview(code);
        let ok = false;
        try {
          ok = await ask(localize("markdownHost.confirmWrite", "Write code to:\n{0}\n\n{1}\n\nOverwrite or create this file?", resolved, preview));
        } catch {
          toast(localize("markdownHost.confirmUnavailable", "Unable to show confirmation dialog"));
          return;
        }
        if (!ok) {
          toast(localize("markdownHost.writeCancelled", "Write cancelled"));
          return;
        }
        try {
          const written = await invoke<string>("shellfs:write-text", {
            path: preferredPath.trim(),
            content: code,
            workspaceRoot: cwd,
          });
          toast(localize("markdownHost.written", "Written to {0}", written));
        } catch (e) {
          toast(String(e).replace(/^Error:\s*/, ""));
        }
        return;
      }

      try {
        const picked = await save({
          defaultPath: joinPath(cwd, defaultSnippetName(language)),
          filters: [
            {
              name: "Code",
              extensions: [defaultSnippetName(language).split(".").pop() || "txt", "txt", "*"],
            },
          ],
        });
        if (!picked) {
          toast(localize("markdownHost.applyCancelled", "Apply cancelled"));
          return;
        }
        target = picked;
      } catch (e) {
        toast(localize("markdownHost.pickPathFailed", "Failed to choose save path: {0}", String(e).replace(/^Error:\s*/, "")));
        return;
      }

      const preview = linePreview(code);
      let ok = false;
      try {
        ok = await ask(localize("markdownHost.confirmWrite", "Write code to:\n{0}\n\n{1}\n\nOverwrite or create this file?", target, preview));
      } catch {
        toast(localize("markdownHost.confirmUnavailable", "Unable to show confirmation dialog"));
        return;
      }
      if (!ok) {
        toast(localize("markdownHost.writeCancelled", "Write cancelled"));
        return;
      }

      try {
        const written = await invoke<string>("shellfs:write-text", {
          path: target,
          content: code,
          workspaceRoot: cwd,
        });
        toast(localize("markdownHost.written", "Written to {0}", written));
      } catch (e) {
        toast(String(e).replace(/^Error:\s*/, ""));
      }
    })();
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
    onApplyCode,
    onDownloadMermaid,
  };
}

export function pathStatToType(kind: string): PathType {
  if (kind === "file") return "file";
  if (kind === "directory") return "directory";
  return "unknown";
}
