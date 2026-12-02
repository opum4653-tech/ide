/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { agentPath } from "@ninide/storage";
import type { NinIDETelemetrySink, NinIDETelemetrySinkEvent } from "./piTelemetryBridge";

export const SPAN_TREE_ENV_FLAG = "NINIDE_SPAN_TREE_EXPORTER";

export interface CreateSpanTreeExporterOptions {

  outputPath?: string;
}

function defaultSpanTreePath(): string {
  return agentPath("span-tree.jsonl");
}

export function isSpanTreeExporterActive(): boolean {
  return process.env[SPAN_TREE_ENV_FLAG] === "1";
}

interface SpanRecord {
  kind: "span.start" | "span.end" | "event";
  span?: string;
  level: "debug" | "info" | "warn" | "error";
  ts: number;
  props?: Record<string, unknown>;
}

export function createStdoutSpanExporter(
  inner: NinIDETelemetrySink,
  options: CreateSpanTreeExporterOptions = {},
): NinIDETelemetrySink {
  if (!isSpanTreeExporterActive()) return inner;
  const outputPath = options.outputPath ?? defaultSpanTreePath();
  let dirEnsured = false;

  let writeChain: Promise<void> = Promise.resolve();
  const writeJsonLine = async (event: NinIDETelemetrySinkEvent) => {
    const record: SpanRecord = event.name.endsWith(".span.start")
      ? { kind: "span.start", span: deriveSpanName(event), level: event.level, ts: event.ts ?? Date.now(), props: event.props }
      : event.name.endsWith(".span.end")
        ? { kind: "span.end", span: deriveSpanName(event), level: event.level, ts: event.ts ?? Date.now(), props: event.props }
        : { kind: "event", ts: event.ts ?? Date.now(), props: event.props, ...event };
    try {
      if (!dirEnsured) {
        await mkdir(dirname(outputPath), { recursive: true });
        dirEnsured = true;
      }
      await appendFile(outputPath, `${JSON.stringify(record)}\n`, "utf8");
    } catch {
       
    }
  };
  return (event) => {
    inner(event);
    writeChain = writeChain.then(() => writeJsonLine(event));
  };
}

function deriveSpanName(event: NinIDETelemetrySinkEvent): string | undefined {
  const props = event.props as { span?: unknown } | undefined;
  return typeof props?.span === "string" ? props.span : undefined;
}

export const SPAN_TREE_KIND = "ninide.span-tree-exporter";
