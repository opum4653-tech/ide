/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from "@app/nls";
import { invoke, save } from "@app/platform/electronApi";
import { isBrainArtifactPath, readBrainArtifact } from "@app/contract/ninsorAgentClient";
import { detectPath } from "@app/markdown/components";
import type { MarkdownConfig, PathType } from "@app/markdown/components/types";

export type MarkdownHostOptions = {
  cwd?: string;
  /** Path of the currently previewed Markdown file, used to resolve relative `./` or `../` links. */
  currentFilePath?: string;
  sessionId?: string | null;
  onToast?: (msg: string) => void;
};

type PathStat = {
  path: string;
  exists: boolean;
  kind: string;
  absolute: string;
};

function dirnameOfPath(filePath: string): string {
  const idx = Math.max(filePath.lastIndexOf("/"), filePath.lastIndexOf("\\"));
  if (idx <= 0) return "";
  return filePath.slice(0, idx);
}

function normalizePosixOrWinSegments(baseDir: string, relative: string): string {
  const sep = baseDir.includes("\\") && !baseDir.includes("/") ? "\\" : "/";
  const driveMatch = /^([a-zA-Z]:)[\\/](.*)$/.exec(baseDir);
  const rootPrefix = driveMatch ? `${driveMatch[1]}${sep}` : baseDir.startsWith("/") ? "/" : "";
  const baseBody = driveMatch ? driveMatch[2]! : baseDir.replace(/^[\\/]+/, "");
  const parts = [...baseBody.split(/[\\/]+/).filter(Boolean), ...relative.split(/[\\/]+/).filter(Boolean)];
  const stack: string[] = [];
  for (const part of parts) {
    if (part === ".") continue;
    if (part === "..") {
      if (stack.length > 0 && stack[stack.length - 1] !== "..") {
        stack.pop();
      } else if (!rootPrefix) {
        stack.push("..");
      }
      continue;
    }
    stack.push(part);
  }
  return `${rootPrefix}${stack.join(sep)}`;
}

function resolveDocumentPath(rawPath: string, currentFilePath?: string): string {
  if (/^(?:[a-zA-Z]:[\\/]|[\\/])/.test(rawPath)) return rawPath;
  if (!currentFilePath) return rawPath;
  const isExplicitDocRel = /^\.\.?[\\/]/.test(rawPath);
  const isRepoRootPrefix = /^(?:src|packages|crates|scripts|extensions|apps|services|docs|build)[\\/]/.test(rawPath);
  if (!isExplicitDocRel && isRepoRootPrefix) {
    return rawPath;
  }
  const docDir = dirnameOfPath(currentFilePath);
  return docDir ? normalizePosixOrWinSegments(docDir, rawPath) : rawPath;
}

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

function openFileInWorkbenchEditor(path: string, cwd?: string, start?: number, end?: number): boolean {
  if (typeof window === "undefined") return false;
  window.dispatchEvent(
    new CustomEvent("app:open-file", {
      detail: {
        path,
        ...(cwd?.trim() ? { cwd } : {}),
        ...(start !== undefined && Number.isFinite(start) && start >= 1 ? { line: Math.floor(start) } : {}),
        ...(end !== undefined && Number.isFinite(end) && end >= (start ?? 1) ? { endLine: Math.floor(end) } : {}),
      },
    }),
  );
  return true;
}

function parseHrefFileTarget(rawHref: string): { path: string; line?: number; endLine?: number } | null {
  let decoded = rawHref.trim();
  if (!decoded || decoded.startsWith("#")) return null;
  if (/^file:\/\//i.test(decoded)) {
    try {
      const u = new URL(decoded);
      const hash = u.hash || "";
      let fsPath = decodeURIComponent(u.pathname || "");
      if (/^\/[a-zA-Z]:/.test(fsPath)) fsPath = fsPath.slice(1);
      decoded = `${fsPath}${hash}`;
    } catch {
      return null;
    }
  }
  const detected = detectPath(decoded);
  if (detected.isPath && detected.purePath && (detected.type === "file" || detected.range?.start)) {
    return {
      path: detected.purePath,
      line: detected.range?.start,
      endLine: detected.range?.end,
    };
  }
  const colonMatch = /^(.+?):(\d+)(?::\d+)?$/.exec(decoded);
  if (colonMatch) {
    const colonDetected = detectPath(colonMatch[1]!);
    if (colonDetected.isPath && colonDetected.purePath) {
      return {
        path: colonDetected.purePath,
        line: parseInt(colonMatch[2]!, 10),
      };
    }
  }
  return null;
}

export function createMarkdownHostConfig(
  opts: MarkdownHostOptions,
): MarkdownConfig {
  const { cwd, currentFilePath, sessionId, onToast } = opts;
  const toast = (msg: string) => onToast?.(msg);

  const resolveLinkTarget = (rawPath: string) => resolveDocumentPath(rawPath, currentFilePath);

  const pathClickHandler: MarkdownConfig["pathClickHandler"] = {
    onPathClick: (path, type, range) => {
      const target = resolveLinkTarget(path);
      if (type !== "directory" && openFileInWorkbenchEditor(target, cwd, range?.start, range?.end)) {
        return;
      }
      void openLocalPath(target, { cwd, type, onToast: toast });
    },
  };

  const resolveCode: MarkdownConfig["resolveCode"] = async (
    _requestId,
    code,
  ) => {
    const detected = detectPath(code);
    const pure = detected.purePath || code.replace(/#L\d+(?:-L?\d+)?$/, "");
     
    if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(pure)) {
      return "symbol";
    }
    try {
      const stat = await invoke<PathStat>("shellfs:stat", {
        path: resolveLinkTarget(pure),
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
    const detected = detectPath(code);
    const purePath = detected.purePath || code.replace(/#L\d+(?:-L?\d+)?$/, "");
    pathClickHandler?.onPathClick(purePath, type, detected.range);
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

    const parsedFile = parseHrefFileTarget(href);
    if (
      parsedFile &&
      openFileInWorkbenchEditor(resolveLinkTarget(parsedFile.path), cwd, parsedFile.line, parsedFile.endLine)
    ) {
      event.preventDefault();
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

  const resolveArtifactHtml: MarkdownConfig["resolveArtifactHtml"] = async (rawSrc) => {
    let candidate = rawSrc.trim();
    if (!candidate) return null;
    if (/^file:\/\//i.test(candidate)) {
      try {
        const parsed = new URL(candidate);
        candidate = decodeURIComponent(parsed.pathname || "");
        if (/^\/[a-zA-Z]:/.test(candidate)) candidate = candidate.slice(1);
      } catch {
        return null;
      }
    }
    if (isBrainArtifactPath(candidate)) {
      const doc = await readBrainArtifact(candidate, sessionId ?? undefined);
      return doc.content;
    }
    if (sessionId && !/[\\/]/.test(candidate) && /\.(html?|svg)$/i.test(candidate)) {
      const doc = await readBrainArtifact(candidate, sessionId);
      return doc.content;
    }
    return null;
  };

  return {
    cwd,
    requestId: sessionId ?? undefined,
    pathClickHandler,
    resolveCode,
    openCodeLink,
    onLinkClick,
    onDownloadMermaid,
    resolveArtifactHtml,
  };
}

export function pathStatToType(kind: string): PathType {
  if (kind === "file") return "file";
  if (kind === "directory") return "directory";
  return "unknown";
}
