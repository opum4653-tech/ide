/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
   
  title?: string;
   
  showReset?: boolean;

  compact?: boolean;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {

    console.error("[ErrorBoundary] Uncaught render error:", error, info.componentStack);
    try {
      const api = (window as Window & { api?: { apiVersion?: number; invoke?: (c: string, args?: unknown) => Promise<unknown> } }).api;
      if (api?.apiVersion === 1 && typeof api.invoke === "function") {
        void api.invoke("diagnostics:record", {
          entries: [{
            level: "fatal",
            category: "renderer",
            incidentKind: "renderer.errorBoundary",
            message: `${this.props.title ? `[${this.props.title}] ` : ""}${error.message}`,
            stack: `${error.stack ?? ""}\nComponentStack:${info.componentStack ?? ""}`,
          }],
        }).catch(() => undefined);
      }
    } catch {
      // ignore diagnostics failure inside error boundary
    }
  }

  handleReset = (): void => {
    this.setState({ error: null });
  };

  handleReload = (): void => {
    if (typeof window !== "undefined" && window.location) {
      window.location.reload();
    }
  };

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    if (this.props.compact) {
      return (
        <div
          className="error-boundary error-boundary--compact"
          role="alert"
          aria-live="assertive"
          style={{
            padding: "16px",
            margin: "12px",
            border: "1px solid var(--wb-border)",
            borderRadius: "8px",
            background: "var(--wb-bg-secondary)",
            fontFamily: "var(--wb-font-sans)",
            color: "var(--wb-text-primary)",
          }}
        >
          <div style={{ fontSize: "var(--wb-font-size-md)", fontWeight: 600, margin: "0 0 6px" }}>
            {this.props.title ?? "An error occurred in this view"}
          </div>
          <div style={{ fontSize: "var(--wb-font-size-sm)", lineHeight: 1.5, margin: "0 0 8px", color: "var(--wb-text-secondary)" }}>
            {error.message?.slice(0, 160) ?? "Unknown error"}
          </div>
          <div style={{ display: "flex", gap: "8px" }}>
            <button
              type="button"
              onClick={this.handleReset}
              style={{
                padding: "4px 12px",
                border: "1px solid var(--wb-border)",
                borderRadius: "4px",
                background: "var(--wb-bg-primary)",
                color: "var(--wb-text-primary)",
                cursor: "pointer",
                fontSize: "var(--wb-font-size-sm)",
              }}
            >
              Retry
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              style={{
                padding: "4px 12px",
                border: "1px solid var(--wb-border)",
                borderRadius: "4px",
                background: "var(--wb-bg-primary)",
                color: "var(--wb-text-primary)",
                cursor: "pointer",
                fontSize: "var(--wb-font-size-sm)",
              }}
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }

    return (
      <div
        className="error-boundary"
        role="alert"
        aria-live="assertive"
        style={{
          padding: "32px",
          maxWidth: "720px",
          margin: "48px auto",
          fontFamily: "var(--wb-font-sans)",
          color: "var(--wb-text-primary)",
          background: "var(--wb-bg-primary)",
          borderRadius: "12px",
          border: "1px solid var(--wb-border)",
        }}
      >
        <h1 style={{ fontSize: "var(--wb-font-size-lg)", margin: "0 0 12px" }}>
          {this.props.title ?? "Something went wrong"}
        </h1>
        <p style={{ margin: "0 0 16px", lineHeight: 1.6, color: "var(--wb-text-secondary)" }}>
          An unexpected render error occurred in the workbench. You can return home or reload the application.
        </p>
        <details
          open
          style={{
            margin: "12px 0",
            padding: "12px",
            background: "var(--wb-bg-secondary)",
            borderRadius: "6px",
            fontSize: "var(--wb-font-size-sm)",
          }}
        >
          <summary style={{ cursor: "pointer", fontWeight: 500 }}>
            Error details
          </summary>
          <pre
            style={{
              margin: "8px 0 0",
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              fontFamily: "var(--wb-font-mono)",
              fontSize: "var(--wb-font-size-xs)",
            }}
          >
            {error.message}
            {"\n\n"}
            {error.stack?.split("\n").slice(0, 8).join("\n")}
          </pre>
        </details>
        <div style={{ display: "flex", gap: "8px" }}>
          {this.props.showReset !== false && (
            <button
              type="button"
              onClick={this.handleReset}
              style={{
                padding: "8px 16px",
                border: "1px solid var(--wb-border)",
                borderRadius: "6px",
                background: "var(--wb-bg-secondary)",
                color: "var(--wb-text-primary)",
                cursor: "pointer",
                fontSize: "var(--wb-font-size-sm)",
              }}
            >
              Return Home
            </button>
          )}
          <button
            type="button"
            onClick={this.handleReload}
            style={{
              padding: "8px 16px",
              border: "1px solid var(--wb-border)",
              borderRadius: "6px",
              background: "var(--wb-bg-secondary)",
              color: "var(--wb-text-primary)",
              cursor: "pointer",
              fontSize: "var(--wb-font-size-sm)",
            }}
          >
            Reload
          </button>
        </div>
      </div>
    );
  }
}
