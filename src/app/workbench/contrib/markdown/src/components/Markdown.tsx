/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from "react";
import { ErrorBoundary as ReactErrorBoundary } from "react-error-boundary";
import { defaultUrlTransform } from "react-markdown";
import { extractClosedMermaidContents, extractClosedWidgetContents, splitStreamingMarkdownBlocks } from "../controller/streamingBlocks";
import { MarkdownCards } from "./MarkdownCards";
import { MarkdownWidget, MarkdownEmbedFrame } from "./MarkdownWidget";
export { extractClosedMermaidContents, extractClosedWidgetContents, splitStreamingMarkdownBlocks };

function useStableConfigParts(config?: MarkdownConfig) {
  const lastRef = useRef<{
    config: MarkdownConfig | undefined;
    parts: {
      pathClickHandler: MarkdownConfig["pathClickHandler"];
      resolveCode: MarkdownConfig["resolveCode"];
      openCodeLink: MarkdownConfig["openCodeLink"];
      renderInlineCodePathIcon: MarkdownConfig["renderInlineCodePathIcon"];
      onCodeBlockAction: MarkdownConfig["onCodeBlockAction"];
      codeBlockActions: MarkdownConfig["codeBlockActions"];
      imageUrlResolver: MarkdownConfig["imageUrlResolver"];
      imageUrlResolverAsync: MarkdownConfig["imageUrlResolverAsync"];
      onImageResolveError: MarkdownConfig["onImageResolveError"];
      onLinkClick: MarkdownConfig["onLinkClick"];
      onDownloadMermaid: MarkdownConfig["onDownloadMermaid"];
      onPreviewMermaid: MarkdownConfig["onPreviewMermaid"];
      resolveArtifactHtml: MarkdownConfig["resolveArtifactHtml"];
      expandThreshold: MarkdownConfig["expandThreshold"];
    };
  }>({ config: undefined, parts: undefined as never });
  if (!config) {
    if (lastRef.current.config !== undefined) {
      lastRef.current = { config: undefined, parts: undefined as never };
    }
    return undefined;
  }
  const prev = lastRef.current.config;
  if (!prev) {
    const parts = {
      pathClickHandler: config.pathClickHandler,
      resolveCode: config.resolveCode,
      openCodeLink: config.openCodeLink,
      renderInlineCodePathIcon: config.renderInlineCodePathIcon,
      onCodeBlockAction: config.onCodeBlockAction,
      codeBlockActions: config.codeBlockActions,
      imageUrlResolver: config.imageUrlResolver,
      imageUrlResolverAsync: config.imageUrlResolverAsync,
      onImageResolveError: config.onImageResolveError,
      onLinkClick: config.onLinkClick,
      onDownloadMermaid: config.onDownloadMermaid,
      onPreviewMermaid: config.onPreviewMermaid,
      resolveArtifactHtml: config.resolveArtifactHtml,
      expandThreshold: config.expandThreshold,
    };
    lastRef.current = { config, parts };
    return parts;
  }
  let parts = lastRef.current.parts;
  let changed = false;
  const next: typeof parts = {
    pathClickHandler: config.pathClickHandler,
    resolveCode: config.resolveCode,
    openCodeLink: config.openCodeLink,
    renderInlineCodePathIcon: config.renderInlineCodePathIcon,
    onCodeBlockAction: config.onCodeBlockAction,
    codeBlockActions: config.codeBlockActions,
    imageUrlResolver: config.imageUrlResolver,
    imageUrlResolverAsync: config.imageUrlResolverAsync,
    onImageResolveError: config.onImageResolveError,
    onLinkClick: config.onLinkClick,
    onDownloadMermaid: config.onDownloadMermaid,
    onPreviewMermaid: config.onPreviewMermaid,
    resolveArtifactHtml: config.resolveArtifactHtml,
    expandThreshold: config.expandThreshold,
  };
  for (const k of Object.keys(next) as Array<keyof typeof next>) {
    if (next[k] !== prev[k]) {
      changed = true;
      break;
    }
  }
  if (changed) {
    parts = next;
    lastRef.current = { config, parts };
  }
  return parts;
}

type ReactMarkdownComponent = typeof import("react-markdown").default;
type RemarkPlugin = unknown;
type RehypePlugin = unknown;

const MemoizedMarkdownChunk = memo(
  function MemoizedMarkdownChunk({
    ReactMarkdown,
    remarkPlugins,
    rehypePlugins,
    components,
    urlTransform,
    content,
  }: {
    ReactMarkdown: ReactMarkdownComponent;
    remarkPlugins: readonly unknown[];
    rehypePlugins: readonly unknown[];
    components: Record<string, unknown>;
    urlTransform: (url: string) => string;
    content: string;
  }) {
    return (
      <ReactMarkdown
        remarkPlugins={remarkPlugins as never}
        rehypePlugins={rehypePlugins as never}
        components={components as never}
        urlTransform={urlTransform}
      >
        {content}
      </ReactMarkdown>
    );
  },
  (prev, next) =>
    prev.content === next.content &&
    prev.ReactMarkdown === next.ReactMarkdown &&
    prev.components === next.components &&
    prev.remarkPlugins === next.remarkPlugins &&
    prev.rehypePlugins === next.rehypePlugins,
);
type LowlightCommon = Record<string, unknown>;
type LinkifyItInstance = import("linkify-it").LinkifyIt;

import { preprocessMarkdown } from "../controller/preprocess";
import { remarkCodeLanguage } from "./plugins/remarkCodeLanguage";
import { remarkLinkifyIt } from "./plugins/remarkLinkifyIt";
import { rehypeCodeBlock } from "./plugins/rehypeCodeBlock";
import { rehypeInlineCode } from "./plugins/rehypeInlineCode";
import { rehypeFixAutolinkBoundary } from "./plugins/rehypeFixAutolinkBoundary";
import { MarkdownPre } from "./MarkdownPre";
import { MarkdownPreMermaid } from "./MarkdownPreMermaid";
import { MarkdownInlineCode } from "./MarkdownInlineCode";
import {
  MARKDOWN_RUNTIME,
  buildSanitizeSchema,
  type MarkdownRuntime,
} from "./markdownRuntime";
import type { MarkdownConfig, MarkdownProps } from "../controller/types";

type BoundaryProps = {
  fallbackText: string;
  remarkPlugins: unknown[];
  rehypePlugins: unknown[];
  components: Record<string, unknown>;
  urlTransform: (url: string) => string;
  ReactMarkdown: ReactMarkdownComponent;
  children: ReactNode;
};

function recordMarkdownBoundaryError(error: unknown, info: ErrorInfo) {
  const err = error instanceof Error ? error : new Error(String(error));
  console.warn("[Markdown] DOM reconciliation error caught:", err.message);
  try {
    const api = (window as Window & { api?: { apiVersion?: number; invoke?: (c: string, args?: unknown) => Promise<unknown> } }).api;
    if (api?.apiVersion === 1 && typeof api.invoke === "function") {
      void api.invoke("diagnostics:record", {
        entries: [{
          level: "warn",
          category: "renderer",
          message: `[MarkdownErrorBoundary] ${err.message}`,
          stack: `${err.stack ?? ""}\n${info.componentStack ?? ""}`,
        }],
      }).catch(() => undefined);
    }
  } catch {
    // ignore
  }
}

function MarkdownErrorBoundary({
  fallbackText,
  remarkPlugins,
  rehypePlugins,
  components,
  urlTransform,
  ReactMarkdown,
  children,
}: BoundaryProps) {
  return (
    <ReactErrorBoundary
      resetKeys={[fallbackText]}
      onError={recordMarkdownBoundaryError}
      fallbackRender={() => (
        <ReactErrorBoundary fallback={<pre className="md-fallback">{fallbackText}</pre>} resetKeys={[fallbackText]}>
          <ReactMarkdown
            remarkPlugins={remarkPlugins as never}
            rehypePlugins={rehypePlugins as never}
            components={components as never}
            urlTransform={urlTransform}
          >
            {fallbackText}
          </ReactMarkdown>
        </ReactErrorBoundary>
      )}
    >
      {children}
    </ReactErrorBoundary>
  );
}

function MarkdownImage({
  src,
  alt,
  config,
  ...imgProps
}: {
  src?: string;
  alt?: string;
  config?: MarkdownConfig;
} & React.ImgHTMLAttributes<HTMLImageElement>) {
  const syncResolved = src ? (config?.imageUrlResolver?.(src) ?? src) : src;
  const [resolvedSrc, setResolvedSrc] = useState(syncResolved);

  useEffect(() => {
    let cancelled = false;
    setResolvedSrc(syncResolved);
    if (!src || !config?.imageUrlResolverAsync) {
      return () => {
        cancelled = true;
      };
    }
    config
      .imageUrlResolverAsync(src)
      .then((asyncResolved) => {
        if (!cancelled && asyncResolved) setResolvedSrc(asyncResolved);
      })
      .catch((error) => {
        config.onImageResolveError?.(error, { src });
      });
    return () => {
      cancelled = true;
    };
  }, [config, src, syncResolved]);

  return <img src={resolvedSrc} alt={alt} {...imgProps} />;
}

function MarkdownInner(props: MarkdownProps) {
  return <MarkdownContent runtime={MARKDOWN_RUNTIME} {...props} />;
}

type MarkdownContentProps = MarkdownProps & { runtime: MarkdownRuntime };

function MarkdownContent({
  runtime,
  children,
  complete = true,
  documentMode = false,
  markdownTheme = "legacy",
  config,
  theme = "light",
}: MarkdownContentProps) {
  const {
    ReactMarkdown,
    remarkGfm,
    remarkBreaks,
    remarkAlert,
    remarkMath,
    rehypeRaw,
    rehypeSlug,
    rehypeKatex,
    rehypeHighlight,
    rehypeSanitize,
    common,
    LinkifyIt,
  } = runtime;
  const rootRef = useRef<HTMLDivElement>(null);

  const preprocessed = useMemo(
    () => preprocessMarkdown(children ?? "", { preserveCodeComments: documentMode, complete }),
    [children, complete, documentMode],
  );
  const closedMermaidBlocks = useMemo(
    () => (complete ? null : extractClosedMermaidContents(preprocessed)),
    [complete, preprocessed],
  );
  const closedMermaidBlocksRef = useRef(closedMermaidBlocks);
  closedMermaidBlocksRef.current = closedMermaidBlocks;
  const closedWidgetBlocks = useMemo(
    () => (complete ? null : extractClosedWidgetContents(preprocessed)),
    [complete, preprocessed],
  );
  const closedWidgetBlocksRef = useRef(closedWidgetBlocks);
  closedWidgetBlocksRef.current = closedWidgetBlocks;
  const completeRef = useRef(complete);
  completeRef.current = complete;

  const stableParts = useStableConfigParts(config);

  const sanitizeSchema = useMemo(
    () => buildSanitizeSchema(runtime.defaultSchema, config),
    [runtime, config],
  );

  const highlightLanguages = useMemo(() => ({ languages: common }), [common]);

  const linkify = useMemo(() => {
    const instance = new LinkifyIt({ fuzzyLink: false, fuzzyIP: false });
    config?.customUrlSchemes?.forEach((s) => {
      if (!s.linkifyValidate) return;
      instance.add(`${s.scheme}:`, { validate: s.linkifyValidate });
    });
    return instance;
  }, [config?.customUrlSchemes]);

  const urlTransform = useMemo(() => {
    const schemes = config?.customUrlSchemes;
    if (!schemes?.length) return defaultUrlTransform;
    const prefixes = schemes.map((s) => `${s.scheme}:`);
    return (value: string) =>
      prefixes.some((p) => value.toLowerCase().startsWith(p))
        ? value
        : defaultUrlTransform(value);
  }, [config?.customUrlSchemes]);

  const remarkPlugins = useMemo(
    () =>
      documentMode
        ? [
            remarkGfm,
            remarkAlert,
            [remarkMath, { singleDollarTextMath: true }] as const,
            [remarkLinkifyIt, { linkify }] as const,
            remarkCodeLanguage,
          ]
        : [
            remarkGfm,
            remarkAlert,
            remarkBreaks,
            [remarkMath, { singleDollarTextMath: true }] as const,
            [remarkLinkifyIt, { linkify }] as const,
            remarkCodeLanguage,
          ],
    [documentMode, linkify, remarkAlert, remarkBreaks, remarkGfm, remarkMath],
  );

  const hasAgentEmbed = preprocessed.includes("<agent-embed");

  const rehypePlugins = useMemo(
    () => [
      ...(documentMode || hasAgentEmbed ? [rehypeRaw] : []),
      ...(documentMode ? [rehypeSlug] : []),
      [rehypeSanitize, sanitizeSchema] as const,
      rehypeFixAutolinkBoundary,
      rehypeCodeBlock,
      rehypeInlineCode,
      [
        rehypeKatex,
        {
          strict: false,
          throwOnError: false,
          errorColor: "var(--wb-status-error)",
          macros: {
            "\\RR": "\\mathbb{R}",
            "\\NN": "\\mathbb{N}",
            "\\ZZ": "\\mathbb{Z}",
            "\\QQ": "\\mathbb{Q}",
            "\\CC": "\\mathbb{C}",
          },
        },
      ] as const,
      [rehypeHighlight, highlightLanguages] as const,
    ],
    [documentMode, hasAgentEmbed, rehypeRaw, rehypeSlug, rehypeSanitize, sanitizeSchema, rehypeKatex, rehypeHighlight, highlightLanguages],
  );

  const components = useMemo(
    () => ({
      pre: ({
        children: preChildren,
        node,
        ...preProps
      }: {
        children?: ReactNode;
        node?: { data?: Record<string, unknown> };
      } & React.HTMLAttributes<HTMLPreElement>) => {
        const language = node?.data?.language as string | undefined;
        const content = node?.data?.content as string | undefined;
        const meta = node?.data?.meta as string | undefined;

        if (language === "mermaid") {
          const fenceComplete =
            completeRef.current ||
            Boolean(content !== undefined && closedMermaidBlocksRef.current?.has(content.replace(/\n$/, "")));
          return (
            <MarkdownPreMermaid
              content={content}
              complete={fenceComplete}
              language={language}
              theme={theme}
              onDownloadMermaid={stableParts?.onDownloadMermaid}
              onPreviewMermaid={stableParts?.onPreviewMermaid}
              codeBlockActions={stableParts?.codeBlockActions}
              requestId={config?.requestId}
              onCodeBlockAction={stableParts?.onCodeBlockAction}
              expandThreshold={stableParts?.expandThreshold}
            >
              {preChildren}
            </MarkdownPreMermaid>
          );
        }

        if (language === "cards") {
          return <MarkdownCards content={content ?? ""} />;
        }

        if (language === "widget" || language === "generative-ui" || language === "html-preview") {
          const widgetComplete =
            completeRef.current ||
            Boolean(content !== undefined && closedWidgetBlocksRef.current?.has(content.replace(/\n$/, "")));
          if (widgetComplete && content?.trim()) {
            return <MarkdownWidget html={content} theme={theme} inline />;
          }
          return (
            <div className="md-widget__pending" aria-busy="true">
              Rendering interactive preview…
            </div>
          );
        }

        if (language === "latex") {
          return (
            <MarkdownPre
              {...preProps}
              language={language}
              code={content}
              meta={meta}
              pathClickHandler={stableParts?.pathClickHandler}
              codeBlockActions={stableParts?.codeBlockActions}
              isLatex
              requestId={config?.requestId}
              onCodeBlockAction={stableParts?.onCodeBlockAction}
            >
              {preChildren}
            </MarkdownPre>
          );
        }

        return (
          <MarkdownPre
            {...preProps}
            language={language}
            code={content}
            meta={meta}
            pathClickHandler={stableParts?.pathClickHandler}
            codeBlockActions={stableParts?.codeBlockActions}
            requestId={config?.requestId}
            onCodeBlockAction={stableParts?.onCodeBlockAction}
          >
            {preChildren}
          </MarkdownPre>
        );
      },
      table: ({
        children: tableChildren,
        ...tableProps
      }: React.TableHTMLAttributes<HTMLTableElement> & {
        children?: ReactNode;
      }) => (
        <div className="md-table-wrapper">
          <table {...tableProps}>{tableChildren}</table>
        </div>
      ),
      code: ({
        children: codeChildren,
        node,
        className,
        ...codeProps
      }: {
        children?: ReactNode;
        node?: { data?: { inline?: boolean } };
        className?: string;
      } & React.HTMLAttributes<HTMLElement>) => {
        if (!node?.data?.inline) {
          return (
            <code className={className} {...codeProps}>
              {codeChildren}
            </code>
          );
        }
        return (
          <MarkdownInlineCode
            pathClickHandler={stableParts?.pathClickHandler}
            resolveCode={stableParts?.resolveCode}
            openCodeLink={stableParts?.openCodeLink}
            requestId={config?.requestId}
            renderPathIcon={stableParts?.renderInlineCodePathIcon}
            className={className}
            {...codeProps}
          >
            {codeChildren}
          </MarkdownInlineCode>
        );
      },
      a: ({
        href,
        title,
        children: aChildren,
        ...aProps
      }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
        children?: ReactNode;
      }) => {
        const isHashAnchor = Boolean(href && href.startsWith("#"));
        const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
          const onLinkClick = stableParts?.onLinkClick;
          if (onLinkClick) {
            if (
              onLinkClick({
                href: href || "",
                title,
                children: aChildren,
                event: e,
              }) === false
            ) {
              e.preventDefault();
              e.stopPropagation();
              return;
            }
          }
          if (isHashAnchor && href) {
            let targetId = href.slice(1);
            try {
              targetId = decodeURIComponent(targetId);
            } catch {
              // keep raw hash fragment if malformed
            }
            const container = rootRef.current;
            const target = container
              ? Array.from(container.querySelectorAll<HTMLElement>("[id]")).find(
                  (el) => el.id === targetId || el.id === `user-content-${targetId}`,
                )
              : null;
            if (target) {
              e.preventDefault();
              target.scrollIntoView({ behavior: "smooth", block: "start" });
            }
          }
        };
        return (
          <a
            href={href}
            title={title}
            onClick={handleClick}
            {...(isHashAnchor ? {} : { target: "_blank", rel: "noopener noreferrer" })}
            {...aProps}
          >
            {aChildren}
          </a>
        );
      },
      "agent-embed": ({
        src,
        title,
      }: {
        src?: string;
        title?: string;
      }) => (
        <MarkdownEmbedFrame
          src={src}
          title={title}
          theme={theme}
          resolveArtifactHtml={stableParts?.resolveArtifactHtml}
        />
      ),
      ...(stableParts?.imageUrlResolver || stableParts?.imageUrlResolverAsync
        ? {
            img: ({
              src,
              alt,
              ...imgProps
            }: React.ImgHTMLAttributes<HTMLImageElement>) => (
              <MarkdownImage src={src} alt={alt} config={config} {...imgProps} />
            ),
          }
        : {}),
    }),

    [
      stableParts?.pathClickHandler,
      stableParts?.resolveCode,
      stableParts?.openCodeLink,
      stableParts?.renderInlineCodePathIcon,
      stableParts?.onCodeBlockAction,
      stableParts?.codeBlockActions,
      stableParts?.imageUrlResolver,
      stableParts?.imageUrlResolverAsync,
      stableParts?.onImageResolveError,
      stableParts?.onLinkClick,
      stableParts?.onDownloadMermaid,
      stableParts?.onPreviewMermaid,
      stableParts?.resolveArtifactHtml,
      stableParts?.expandThreshold,
      theme,
    ],
  );

  const themeClass = documentMode
    ? "markdown-body markdown-body--document"
    : markdownTheme === "loose" || markdownTheme === "reasoning"
      ? "markdown-body md-font-size-fixed"
      : "markdown-body";

  const streamingBlocks = useMemo(() => {
    if (complete || documentMode) return null;
    const parts = splitStreamingMarkdownBlocks(preprocessed);
    return parts.length > 1 ? parts : null;
  }, [complete, documentMode, preprocessed]);

  return (
    <div ref={rootRef} className={themeClass} data-md-theme={markdownTheme}>
      <MarkdownErrorBoundary
        fallbackText={preprocessed}
        remarkPlugins={remarkPlugins as unknown[]}
        rehypePlugins={rehypePlugins as unknown[]}
        components={components as Record<string, unknown>}
        urlTransform={urlTransform}
        ReactMarkdown={ReactMarkdown}
      >
        {streamingBlocks ? (
          streamingBlocks.map((block, idx) => (
            <MemoizedMarkdownChunk
              key={`md-blk-${idx}`}
              ReactMarkdown={ReactMarkdown}
              remarkPlugins={remarkPlugins}
              rehypePlugins={rehypePlugins}
              components={components as Record<string, unknown>}
              urlTransform={urlTransform}
              content={block}
            />
          ))
        ) : (
          <ReactMarkdown
            remarkPlugins={remarkPlugins as never}
            rehypePlugins={rehypePlugins as never}
            components={components as never}
            urlTransform={urlTransform}
          >
            {preprocessed}
          </ReactMarkdown>
        )}
      </MarkdownErrorBoundary>
    </div>
  );
}

export const Markdown = memo(MarkdownInner, (prev, next) => {
  return (
    prev.children === next.children &&
    prev.complete === next.complete &&
    prev.documentMode === next.documentMode &&
    prev.theme === next.theme &&
    prev.config === next.config &&
    prev.markdownTheme === next.markdownTheme
  );
});

export type { MarkdownProps, MarkdownConfig, MarkdownTheme } from "../controller/types";
