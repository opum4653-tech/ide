/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ErrorInfo, ReactNode } from "react";
import { ErrorBoundary as ReactErrorBoundary, type FallbackProps } from "react-error-boundary";

interface Props {
  children: ReactNode;
  title?: string;
  showReset?: boolean;
  compact?: boolean;
}

function recordErrorBoundaryIncident(title: string | undefined, error: unknown, info: ErrorInfo): void {
  const err = error instanceof Error ? error : new Error(String(error));
  console.error("[ErrorBoundary] Uncaught render error:", err, info.componentStack);
  try {
    const api = (window as Window & { api?: { apiVersion?: number; invoke?: (c: string, args?: unknown) => Promise<unknown> } }).api;
    if (api?.apiVersion === 1 && typeof api.invoke === "function") {
      void api.invoke("diagnostics:record", {
        entries: [{
          level: "fatal",
          category: "renderer",
          incidentKind: "renderer.errorBoundary",
          message: `${title ? `[${title}] ` : ""}${err.message}`,
          stack: `${err.stack ?? ""}\nComponentStack:${info.componentStack ?? ""}`,
        }],
      }).catch(() => undefined);
    }
  } catch {
    // ignore diagnostics failure inside error boundary
  }
}

function handleReload(): void {
  if (typeof window !== "undefined" && window.location) {
    window.location.reload();
  }
}

function ErrorFallbackView({
  error: rawError,
  resetErrorBoundary,
  title,
  showReset,
  compact,
}: FallbackProps & { title?: string; showReset?: boolean; compact?: boolean }) {
  const error = rawError instanceof Error ? rawError : new Error(String(rawError));

  if (compact) {
    return (
      <div
        className="wb-error-surface wb-error-surface--compact"
        role="alert"
        aria-live="assertive"
      >
        <div className="wb-error-surface__title">
          {title ?? "An error occurred in this view"}
        </div>
        <div className="wb-error-surface__detail">
          {error.message?.slice(0, 160) ?? "Unknown error"}
        </div>
        <div className="wb-error-surface__actions">
          <button
            type="button"
            className="wb-error-surface__btn"
            onClick={resetErrorBoundary}
          >
            Retry
          </button>
          <button
            type="button"
            className="wb-error-surface__btn wb-error-surface__btn--primary"
            onClick={handleReload}
          >
            Reload App
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="wb-error-surface wb-error-surface--full"
      role="alert"
      aria-live="assertive"
    >
      <h1 className="wb-error-surface__title">
        {title ?? "Something went wrong"}
      </h1>
      <p className="wb-error-surface__detail">
        An unexpected render error occurred in the workbench. You can return home or reload the application.
      </p>
      <details open className="wb-error-surface__details">
        <summary className="wb-error-surface__summary">
          Error details
        </summary>
        <pre className="wb-error-surface__pre">
          {error.message}
          {"\n\n"}
          {error.stack?.split("\n").slice(0, 8).join("\n")}
        </pre>
      </details>
      <div className="wb-error-surface__actions">
        {showReset !== false && (
          <button
            type="button"
            className="wb-error-surface__btn"
            onClick={resetErrorBoundary}
          >
            Return Home
          </button>
        )}
        <button
          type="button"
          className="wb-error-surface__btn wb-error-surface__btn--primary"
          onClick={handleReload}
        >
          Reload
        </button>
      </div>
    </div>
  );
}

export function ErrorBoundary({ children, title, showReset, compact }: Props): ReactNode {
  return (
    <ReactErrorBoundary
      onError={(error, info) => recordErrorBoundaryIncident(title, error, info)}
      fallbackRender={(fallbackProps) => (
        <ErrorFallbackView
          {...fallbackProps}
          title={title}
          showReset={showReset}
          compact={compact}
        />
      )}
    >
      {children}
    </ReactErrorBoundary>
  );
}
