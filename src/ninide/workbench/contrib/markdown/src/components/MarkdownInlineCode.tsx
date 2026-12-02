/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { localize } from "@ninide/nls";
import Copy from "lucide-react/dist/esm/icons/copy";
import Check from "lucide-react/dist/esm/icons/check";
import type { MarkdownConfig, PathType } from "../controller/types";
import { detectPath, truncatePathDisplay } from "./utils/pathDetector";

type Props = {
  children?: ReactNode;
  className?: string;
  pathClickHandler?: MarkdownConfig["pathClickHandler"];
  resolveCode?: MarkdownConfig["resolveCode"];
  openCodeLink?: MarkdownConfig["openCodeLink"];
  requestId?: string;
  renderPathIcon?: MarkdownConfig["renderInlineCodePathIcon"];
};

const resolvedTypeCache = new Map<string, PathType>();
const resolvingPromiseCache = new Map<string, Promise<PathType>>();

function getCacheKey(requestId: string, code: string) {
  return `${requestId}:${code}`;
}

function childrenToCode(children: ReactNode): string {
  if (typeof children === "string") return children;
  if (typeof children === "number") return String(children);
  if (Array.isArray(children)) return children.map(childrenToCode).join("");
  return String(children ?? "");
}

export const MarkdownInlineCode = memo(function MarkdownInlineCode({
  children,
  className = "",
  pathClickHandler,
  resolveCode,
  openCodeLink,
  requestId,
  renderPathIcon,
}: Props) {
  const code = useMemo(() => childrenToCode(children), [children]);

  const pathDetection = useMemo(() => {
    if (!pathClickHandler?.onPathClick && !resolveCode) return { isPath: false as const };
    return detectPath(code);
  }, [code, pathClickHandler, resolveCode]);

  const cacheKey = requestId ? getCacheKey(requestId, code) : "";
  const [resolvedType, setResolvedType] = useState<PathType | undefined>(() => {
    if (cacheKey) return resolvedTypeCache.get(cacheKey);
    return undefined;
  });

  useEffect(() => {
    if (!resolveCode || !requestId || !pathDetection.isPath) return;
    const key = getCacheKey(requestId, code);
    const cached = resolvedTypeCache.get(key);
    if (cached !== undefined) {
      setResolvedType(cached);
      return;
    }
    const existing = resolvingPromiseCache.get(key);
    if (existing) {
      existing.then(setResolvedType);
      return;
    }
    const promise = resolveCode(requestId, code)
      .then((result) => {
        resolvedTypeCache.set(key, result);
        resolvingPromiseCache.delete(key);
        setResolvedType(result);
        return result;
      })
      .catch(() => {
        const fallback: PathType = "unknown";
        resolvedTypeCache.set(key, fallback);
        resolvingPromiseCache.delete(key);
        setResolvedType(fallback);
        return fallback;
      });
    resolvingPromiseCache.set(key, promise);
  }, [resolveCode, requestId, code, pathDetection.isPath]);

  const heuristicType = pathDetection.isPath ? pathDetection.type : undefined;

  const shouldHighlight = useMemo(() => {
    if (resolveCode && requestId) {
      return (
        resolvedType === "file" ||
        resolvedType === "directory" ||
        resolvedType === "symbol"
      );
    }
    if (pathClickHandler?.onPathClick && heuristicType && heuristicType !== "unknown") {
      return true;
    }
    return false;
  }, [resolveCode, requestId, resolvedType, pathClickHandler, heuristicType]);

  const finalType: PathType | undefined = useMemo(() => {
    if (resolveCode && requestId && resolvedType && resolvedType !== "unknown") {
      return resolvedType;
    }
    if (heuristicType && heuristicType !== "unknown") return heuristicType;
    return undefined;
  }, [resolveCode, requestId, resolvedType, heuristicType]);

  const handleClick = useCallback(() => {
    if (!shouldHighlight || !finalType) return;
    if (openCodeLink && requestId) {
      try {
        openCodeLink(requestId, code, finalType);
      } catch {
         
      }
      return;
    }
    if (pathClickHandler?.onPathClick) {
      const purePath = pathDetection.purePath || code;
      pathClickHandler.onPathClick(purePath, finalType, pathDetection.range);
    }
  }, [
    shouldHighlight,
    finalType,
    openCodeLink,
    requestId,
    code,
    pathClickHandler,
    pathDetection,
  ]);

  const handleCopy = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      e.preventDefault();
      const text = code;
      if (!text) return;
      const done = () => setCopied(true);
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(() => {
          try {
            const ta = document.createElement("textarea");
            ta.value = text;
            ta.style.position = "fixed";
            ta.style.left = "-9999px";
            document.body.appendChild(ta);
            ta.select();
            document.execCommand("copy");
            document.body.removeChild(ta);
            done();
          } catch {
             
          }
        });
        return;
      }
       
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        done();
      } catch {
         
      }
    },
    [code],
  );

  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(t);
  }, [copied]);
  if (shouldHighlight && finalType) {
    const titleText =
      finalType === "symbol"
        ? localize("markdown.inline.jumpToSymbol", "Jump to symbol")
        : finalType === "file"
          ? localize("markdown.inline.openFile", "Open file")
          : localize("markdown.inline.openDir", "Open folder");
    const iconNode = renderPathIcon?.({
      code,
      purePath: pathDetection.purePath || code,
      type: finalType,
    });

return (
      <button
        type="button"
        className={[className, "md-inline-code", "md-clickable-path", `md-path-type-${finalType}`]
          .filter(Boolean)
          .join(" ")}
        onClick={handleClick}
        title={titleText}
      >
        {iconNode ? <span className="md-clickable-path-icon">{iconNode}</span> : null}
        {truncatePathDisplay(code)}
      </button>
    );
  }

  return (
    <code className={["md-inline-code", className].filter(Boolean).join(" ")}>
      <span className="md-inline-code__text">{children}</span>
      <button
        type="button"
        className={
          "md-inline-code__copy" + (copied ? " md-inline-code__copy--ok" : "")
        }
        aria-label={copied ? localize("markdown.code.copied", "Copied") : localize("markdown.code.copy", "Copy")}
        title={copied ? localize("markdown.code.copied", "Copied") : localize("markdown.inline.copyCode", "Copy code")}
        onClick={handleCopy}
        tabIndex={-1}
      >
        {copied ? (
          <Check size={12} strokeWidth={2} aria-hidden="true" />
        ) : (
          <Copy size={12} strokeWidth={2} aria-hidden="true" />
        )}
      </button>
    </code>
  );
});
