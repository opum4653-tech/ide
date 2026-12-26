/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createRequire } from "node:module";
import {
  NOOP_TELEMETRY_CONTEXT,
  type TelemetryContext,
  type TelemetrySpan,
  type TelemetrySpanDefinition,
  type TelemetrySchemaDefinition,
  type SpanLink,
  type SpanOptions,
} from "@earendil-works/pi-telemetry";
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";

export interface AppTelemetrySinkEvent {
  name: string;
  level: "debug" | "info" | "warn" | "error";
  props?: Record<string, unknown>;
  ts?: number;
}

export interface AppTelemetrySink {
  (event: AppTelemetrySinkEvent): void;
}

const SPAN_NAMESPACE = "pi.telemetry";

function levelForStatus(status: "ok" | "error" | "unset"): "debug" | "info" | "warn" | "error" {
  if (status === "error") return "error";
  if (status === "unset") return "debug";
  return "info";
}

interface MutableSpanState {
  status: "ok" | "error" | "unset";
  statusError: { name: string; message: string } | undefined;
  collectedAttrs: Record<string, unknown>;
}

function buildSpan(name: string, attrs: Record<string, unknown> | undefined, sink: AppTelemetrySink, state?: MutableSpanState): TelemetrySpan {

  const local: MutableSpanState = state ?? {
    status: "unset",
    statusError: undefined,
    collectedAttrs: { ...(attrs ?? {}) },
  };

  sink({
    name: `${SPAN_NAMESPACE}.span.start`,
    level: "debug",
    props: { span: name, ...(attrs ?? {}) },
    ts: Date.now(),
  });

  return {
    async startSpan<T>(options: SpanOptions, callback: (span: TelemetrySpan) => T | Promise<T>): Promise<T> {

      const inner = buildSpan(options.name ?? "child", options.attributes as Record<string, unknown> | undefined, sink, local);
      return callback(inner);
    },
    addLink(link: SpanLink) {
      sink({
        name: `${SPAN_NAMESPACE}.link`,
        level: "debug",
        props: { span: name, ...(link.attributes ?? {}) },
      });
    },
    addEvent(eventName: string, eventAttrs?: Record<string, unknown>) {
      sink({
        name: `${SPAN_NAMESPACE}.event`,
        level: "debug",
        props: { span: name, event: eventName, ...(eventAttrs ?? {}) },
      });
    },
    setAttributes(next: Record<string, unknown>) {
      Object.assign(local.collectedAttrs, next);
    },
    setStatus(next) {
      local.status = next.status;
      if (next.status === "error") local.statusError = next.error;
    },
  };
}

export function createAppTelemetryContext(sink: AppTelemetrySink): TelemetryContext {
  return {
    async startSpan<T>(options: SpanOptions, callback: (span: TelemetrySpan) => T | Promise<T>): Promise<T> {
      const state: MutableSpanState = {
        status: "unset",
        statusError: undefined,
        collectedAttrs: { ...(options.attributes as Record<string, unknown> | undefined) },
      };
      const span = buildSpan(options.name, state.collectedAttrs, sink, state);
      try {
        const result = await callback(span);
        if (state.status === "unset") state.status = "ok";
        sink({
          name: `${SPAN_NAMESPACE}.span.end`,
          level: levelForStatus(state.status),
          props: state.statusError
            ? { span: options.name, status: state.status, error: state.statusError, ...state.collectedAttrs }
            : { span: options.name, status: state.status, ...state.collectedAttrs },
          ts: Date.now(),
        });
        return result;
      } catch (err) {
        const error = err instanceof Error
          ? { name: err.name, message: err.message }
          : { name: "Error", message: String(err) };
        sink({
          name: `${SPAN_NAMESPACE}.span.end`,
          level: "error",
          props: { span: options.name, status: "error" as const, error, ...state.collectedAttrs },
          ts: Date.now(),
        });
        throw err;
      }
    },
  };
}

export function createTelemetryBridgeExtension(sink: AppTelemetrySink): ExtensionFactory {
  const context = createAppTelemetryContext(sink);
  let startHarnessSpan:
    | (<Result>(
        ctx: TelemetryContext,
        name: string,
        attrs: Record<string, unknown>,
        cb: (span: TelemetrySpan) => Result | Promise<Result>,
      ) => Promise<Result>)
    | undefined;
  return (ninsorAgent) => {
    const api = ninsorAgent as unknown as Record<string, unknown> & {
      on?: (event: string, handler: (...args: unknown[]) => void) => void;
    };
    if (typeof api.on !== "function") return;
    api.on("turn_start", (event: unknown) => {
      const payload = (event ?? {}) as { sessionId?: string };
      const sessionId = typeof payload.sessionId === "string" ? payload.sessionId : "unknown";
      const start = () => {
        if (!startHarnessSpan) {
          try {
            const req = createRequire(import.meta.url);
            startHarnessSpan = (
              req("@earendil-works/pi-agent-core") as { startHarnessSpan?: typeof startHarnessSpan }
            ).startHarnessSpan;
          } catch {
            // Optional span helper unavailable
          }
        }
        return startHarnessSpan?.(
          context,
          "turn",
          { sessionId, kind: "app-bridge" },
          async (span) => {
            void span;
            return undefined;
          },
        );
      };
      void start();
    });
    api.on("turn_end", (event: unknown) => {
      const payload = (event ?? {}) as { sessionId?: string; messageCount?: number };
      sink({
        name: `${SPAN_NAMESPACE}.turn.end`,
        level: "info",
        props: { sessionId: payload.sessionId, messageCount: payload.messageCount },
      });
    });
    api.on("session_shutdown", (event: unknown) => {
      const payload = (event ?? {}) as { sessionId?: string };
      sink({
        name: `${SPAN_NAMESPACE}.session.shutdown`,
        level: "info",
        props: { sessionId: payload.sessionId },
      });
    });
  };
}

export const PI_TELEMETRY_NOOP: TelemetryContext = NOOP_TELEMETRY_CONTEXT;

export const PI_TELEMETRY_BRIDGE_KIND = "app.pi-telemetry-bridge";

export const PI_TELEMETRY_IPC_CHANNEL = "pi://telemetry";

export interface CreateMainTelemetrySinkOptions {
   
  aegisMode?: boolean;
}

export interface NinsorAgentTelemetryIpcEvent {
  name: string;
  level: "debug" | "info" | "warn" | "error";
  props?: Record<string, unknown>;
  ts?: number;
}

export function createMainTelemetrySink(
  emit: (channel: string, payload: NinsorAgentTelemetryIpcEvent) => void,
  options: CreateMainTelemetrySinkOptions = {},
): AppTelemetrySink {
  const namespacePrefix = options.aegisMode ? "wb.telemetry" : SPAN_NAMESPACE;
  return (event) => {
    try {
      emit(PI_TELEMETRY_IPC_CHANNEL, {
        ...event,
        name: event.name.startsWith("pi.telemetry.") ? `${namespacePrefix}.${event.name.slice("pi.telemetry.".length)}` : event.name,
      });
    } catch {
       
    }
  };
}
export type _NinsorTelemetrySchemaHook = TelemetrySchemaDefinition;
export type _NinsorTelemetrySpanHook = TelemetrySpanDefinition;
