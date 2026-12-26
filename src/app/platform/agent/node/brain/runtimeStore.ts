/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from "node:path";
import {
  BrainOpsStore,
  CodebaseDiscoveryStore,
  CodebaseIndexStore,
  closeStorage,
  KnowledgeGraphStore,
  ObservationalMemoryStore,
  openStorage,
  RewindBlobStore,
  SignalQueueStore,
  ThreadStateStore,
  WorkflowJournalStore,
  type OpenStorageResult,
  type SqliteDriver,
} from "@app/storage";
import { ninsorAgentHome } from "../host/core/hostPaths";

export interface BrainStorageBundle {
  readonly driver: SqliteDriver;
  readonly workflows: WorkflowJournalStore;
  readonly observationalMemory: ObservationalMemoryStore;
  readonly threadState: ThreadStateStore;
  readonly signals: SignalQueueStore;
  readonly ops: BrainOpsStore;
  readonly codebase: CodebaseIndexStore;
  readonly discovery: CodebaseDiscoveryStore;
  readonly knowledge: KnowledgeGraphStore;
  readonly rewindBlobs: RewindBlobStore;
  readonly ownsDriver: boolean;
}

let activeBundle: BrainStorageBundle | null = null;
let openingPromise: Promise<BrainStorageBundle> | null = null;
let openedResult: OpenStorageResult | null = null;

export function createBrainStorageFromDriver(
  driver: SqliteDriver,
  ownsDriver = false,
): BrainStorageBundle {
  return {
    driver,
    workflows: new WorkflowJournalStore(driver),
    observationalMemory: new ObservationalMemoryStore(driver),
    threadState: new ThreadStateStore(driver),
    signals: new SignalQueueStore(driver),
    ops: new BrainOpsStore(driver),
    codebase: new CodebaseIndexStore(driver),
    discovery: new CodebaseDiscoveryStore(driver),
    knowledge: new KnowledgeGraphStore(driver),
    rewindBlobs: new RewindBlobStore(driver),
    ownsDriver,
  };
}

export function setBrainStorageForTests(bundle: BrainStorageBundle | null): void {
  activeBundle = bundle;
  openingPromise = null;
  openedResult = null;
}

export function peekBrainStorage(): BrainStorageBundle | null {
  return activeBundle;
}

export async function getBrainStorage(dbPath?: string): Promise<BrainStorageBundle> {
  if (activeBundle) return activeBundle;
  if (openingPromise) return openingPromise;

  const targetPath = dbPath ?? join(ninsorAgentHome(), "app.sqlite");
  openingPromise = openStorage({ filePath: targetPath, appVersion: "app-brain" })
    .then((opened) => {
      openedResult = opened;
      activeBundle = createBrainStorageFromDriver(opened.driver, true);
      return activeBundle;
    })
    .finally(() => {
      openingPromise = null;
    });
  return openingPromise;
}

export async function disposeBrainStorage(): Promise<void> {
  const toClose = openedResult;
  activeBundle = null;
  openingPromise = null;
  openedResult = null;
  if (toClose) {
    await closeStorage(toClose).catch(() => undefined);
  }
}
