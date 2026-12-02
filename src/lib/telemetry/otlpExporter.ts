/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { TelemetryEvent, TelemetryMetric } from "./telemetryContract";

export interface OtlpConfig {
   
  endpoint: string;
   
  serviceName: string;
   
  headers?: Record<string, string>;
}

export function eventToOtlpLog(event: TelemetryEvent, config: OtlpConfig): Record<string, unknown> {
  const severity = event.level === "error" ? "ERROR" : event.level === "warn" ? "WARN" : "INFO";
  return {
    resourceLogs: [
      {
        resource: { attributes: [{ key: "service.name", value: { stringValue: config.serviceName } }] },
        scopeLogs: [
          {
            scope: { name: "ninide" },
            logRecords: [
              {
                timeUnixNano: String((event.ts ?? Date.now()) * 1_000_000),
                severityText: severity,
                body: { stringValue: event.name },
                attributes: Object.entries(event.props ?? {}).map(([k, v]) => ({
                  key: k,
                  value: { stringValue: String(v) },
                })),
              },
            ],
          },
        ],
      },
    ],
  };
}

export function metricToOtlpMetric(metric: TelemetryMetric, config: OtlpConfig): Record<string, unknown> {
  return {
    resourceMetrics: [
      {
        resource: { attributes: [{ key: "service.name", value: { stringValue: config.serviceName } }] },
        scopeMetrics: [
          {
            scope: { name: "ninide" },
            metrics: [
              {
                name: metric.name,
                description: metric.props?.description as string | undefined,
                sum: {
                  dataPoints: [
                    {
                      timeUnixNano: String(Date.now() * 1_000_000),
                      asDouble: metric.value,
                      attributes: Object.entries(metric.props ?? {})
                        .filter(([k]) => k !== "description")
                        .map(([k, v]) => ({ key: k, value: { stringValue: String(v) } })),
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
    ],
  };
}

export interface HttpSender {
  post(url: string, body: string, headers?: Record<string, string>): Promise<{ ok: boolean; status: number }>;
}

export async function exportEventsBatch(
  events: TelemetryEvent[],
  config: OtlpConfig,
  sender: HttpSender,
): Promise<{ ok: boolean; status: number; count: number }> {
  if (events.length === 0) return { ok: true, status: 0, count: 0 };
   
  const body = {
    resourceLogs: [
      {
        resource: { attributes: [{ key: "service.name", value: { stringValue: config.serviceName } }] },
        scopeLogs: [
          {
            scope: { name: "ninide" },
            logRecords: events.map((e) => ({
              timeUnixNano: String((e.ts ?? Date.now()) * 1_000_000),
              severityText: e.level === "error" ? "ERROR" : e.level === "warn" ? "WARN" : "INFO",
              body: { stringValue: e.name },
              attributes: Object.entries(e.props ?? {}).map(([k, v]) => ({
                key: k,
                value: { stringValue: String(v) },
              })),
            })),
          },
        ],
      },
    ],
  };
  const res = await sender.post(config.endpoint, JSON.stringify(body), {
    "Content-Type": "application/json",
    ...config.headers,
  });
  return { ok: res.ok, status: res.status, count: events.length };
}

export const defaultHttpSender: HttpSender = {
  async post(url, body, headers) {
    if (typeof fetch === "undefined") return { ok: false, status: 0 };
    const res = await fetch(url, { method: "POST", body, headers });
    return { ok: res.ok, status: res.status };
  },
};
