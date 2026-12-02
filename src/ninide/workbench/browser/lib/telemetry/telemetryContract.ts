/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type TelemetryLevel = "debug" | "info" | "warn" | "error";

const LEVEL_ORDER: Record<TelemetryLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

export interface TelemetryEvent {
   
  name: string;
   
  level: TelemetryLevel;
   
  props?: Record<string, unknown>;
   
  ts?: number;
}

export interface TelemetryMetric {
  name: string;
   
  value: number;
   
  kind: "counter" | "timing" | "gauge";
  props?: Record<string, unknown>;
}

export interface TelemetryProvider {
  id: string;
   
  isEnabled(): boolean;
   
  reportEvent(event: TelemetryEvent): void;
   
  reportMetric(metric: TelemetryMetric): void;
}

interface TelemetryState {
  providers: TelemetryProvider[];
   
  minLevel: TelemetryLevel;
   
  sampleRate: number;
}

const state: TelemetryState = {
  providers: [],
  minLevel: "info",
  sampleRate: 1,
};

export function registerTelemetryProvider(p: TelemetryProvider): void {
  if (state.providers.some((x) => x.id === p.id)) return;
  state.providers.push(p);
}

export function setMinLevel(level: TelemetryLevel): void {
  state.minLevel = level;
}

export function setSampleRate(rate: number): void {
  state.sampleRate = Math.max(0, Math.min(1, rate));
}

export function resetTelemetry(): void {
  state.providers = [];
  state.minLevel = "info";
  state.sampleRate = 1;
}

export function listProviderIds(): string[] {
  return state.providers.map((p) => p.id);
}

export function shouldReport(level: TelemetryLevel, minLevel: TelemetryLevel = state.minLevel): boolean {
  return LEVEL_ORDER[level] >= LEVEL_ORDER[minLevel];
}

export function shouldSample(random: number, rate: number = state.sampleRate): boolean {
  return random < rate;
}

export function reportEvent(
  name: string,
  level: TelemetryLevel,
  props?: Record<string, unknown>,
  opts?: { random?: number; ts?: number },
): number {
  if (!shouldReport(level)) return 0;
  if (opts?.random !== undefined && !shouldSample(opts.random)) return 0;
  const event: TelemetryEvent = { name, level, props, ts: opts?.ts ?? Date.now() };
  let n = 0;
  for (const p of state.providers) {
    if (!p.isEnabled()) continue;
    try {
      p.reportEvent(event);
      n += 1;
    } catch {
       
    }
  }
  return n;
}

export function reportMetric(
  name: string,
  value: number,
  kind: TelemetryMetric["kind"] = "counter",
  props?: Record<string, unknown>,
): number {
  const metric: TelemetryMetric = { name, value, kind, props };
  let n = 0;
  for (const p of state.providers) {
    if (!p.isEnabled()) continue;
    try {
      p.reportMetric(metric);
      n += 1;
    } catch {
       
    }
  }
  return n;
}

export function createConsoleTelemetryProvider(deps: {
  isEnabled?: () => boolean;
  sink: (event: TelemetryEvent) => void;
}): TelemetryProvider {
  return {
    id: "console",
    isEnabled: deps.isEnabled ?? (() => true),
    reportEvent: (e) => deps.sink(e),
    reportMetric: (m) =>
      deps.sink({ name: `metric:${m.name}`, level: "info", props: { ...m.props, value: m.value, kind: m.kind } }),
  };
}
