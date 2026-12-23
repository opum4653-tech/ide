/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type AgentHostState } from "../../../../../../packages/agents/main/src/core/stateShape";
import { disposeProfileTypertRegistrations } from "./profile/contributionsPure";
import type { RemoteContribution } from "../../harness/remoteDispatch";
import type { TypertHostContribution } from "@app/plugin-host";

let state: AgentHostState | null = null;

let emitPluginEventImpl: (type: string, payload: unknown) => void = () => undefined;
let discoverRemoteImpl: () => Promise<Map<string, RemoteContribution>> = async () => new Map();
let discoverTypertImpl: () => Promise<Map<string, TypertHostContribution>> = async () => new Map();
let serializeRemoteImpl: (contribution: any) => RemoteContribution = (c) => c;
let remoteServiceContextImpl: () => any = () => ({});

export interface InstallProfileArtifactReconcilerDeps {
  state: AgentHostState;
  emitPluginEvent: (type: string, payload: unknown) => void;
   
  discoverRemote?: () => Promise<Map<string, RemoteContribution>>;
   
  discoverTypert?: () => Promise<Map<string, TypertHostContribution>>;
   
  serializeRemote?: (contribution: any) => RemoteContribution;
   
  remoteServiceContext?: () => any;
}

export function installProfileArtifactReconciler(deps: InstallProfileArtifactReconcilerDeps): void {
  if (deps.state) state = deps.state;
  if (deps.emitPluginEvent) emitPluginEventImpl = deps.emitPluginEvent;
  if (deps.discoverRemote) discoverRemoteImpl = deps.discoverRemote;
  if (deps.discoverTypert) discoverTypertImpl = deps.discoverTypert;
  if (deps.serializeRemote) serializeRemoteImpl = deps.serializeRemote;
  if (deps.remoteServiceContext) remoteServiceContextImpl = deps.remoteServiceContext;
}

export function __resetProfileArtifactReconcilerForTest(): void {
  state = null;
  emitPluginEventImpl = () => undefined;
  discoverRemoteImpl = async () => new Map();
  discoverTypertImpl = async () => new Map();
  serializeRemoteImpl = (c: any) => c;
  remoteServiceContextImpl = () => ({});
}

export async function discoverProfileRemoteContributions(): Promise<Map<string, RemoteContribution>> {
  if (!state) throw new Error("profile-artifact-reconciler: not installed");
  return discoverRemoteImpl();
}

export async function discoverProfileTypertContributions(): Promise<Map<string, TypertHostContribution>> {
  if (!state) throw new Error("profile-artifact-reconciler: not installed");
  return discoverTypertImpl();
}

export function clearProfileArtifacts(): void {
  if (!state) throw new Error("profile-artifact-reconciler: not installed");
  disposeProfileTypertRegistrations(state.profileTypertContributions.values());
  state.profileTypertContributions.clear();
  for (const packageName of state.profileRemoteContributions.keys()) {
    state.remoteDispatcher.unregister(packageName);
  }
  state.profileRemoteContributions.clear();
}

export function installProfileArtifacts(
  remoteContributions: Map<string, RemoteContribution>,
  typertContributions: Map<string, TypertHostContribution>,
): void {
  if (!state) throw new Error("profile-artifact-reconciler: not installed");
  const typert = state.context?.get("typert") as { register?: (contribution: unknown) => () => void } | undefined;
  if (!typert?.register && typertContributions.size > 0) {
    throw new Error("app-typert: registry is unavailable");
  }

  const installedRemote = new Map<string, RemoteContribution>();
  const installedTypert = new Map<string, { contribution: TypertHostContribution; dispose: () => void; remoteDispose?: () => void }>();
  try {
    for (const contribution of remoteContributions.values()) {

      installedRemote.set(contribution.package, contribution);
      state.remoteDispatcher.register(contribution, remoteServiceContextImpl());
    }
    if (typert?.register) {
      for (const contribution of typertContributions.values()) {
        const remote = remoteContributions.get(contribution.package);
        let remoteDispose: (() => void) | undefined;
        if (!remote && contribution.invocations.length > 0) {
          const generated = serializeRemoteImpl({
            package: contribution.package,
            descriptors: contribution.invocations,
          }) as RemoteContribution;
          installedRemote.set(contribution.package, generated);
          state.remoteDispatcher.register(generated, remoteServiceContextImpl());
          remoteDispose = () => {
            state!.remoteDispatcher.unregister(contribution.package);
          };
        }
        installedTypert.set(contribution.package, {
          contribution,
          dispose: typert.register(contribution) as () => void,
          remoteDispose,
        });
      }
    }
  } catch (error) {
    disposeProfileTypertRegistrations(installedTypert.values());
    for (const packageName of installedRemote.keys()) {
      state.remoteDispatcher.unregister(packageName);
    }
    throw error;
  }
  state.profileRemoteContributions = installedRemote;
  state.profileTypertContributions = installedTypert;
}

export async function reconcileProfileArtifacts(): Promise<void> {
  if (!state) throw new Error("profile-artifact-reconciler: not installed");
  state.profileArtifactGeneration += 1;
  state.rendererPluginManifestCache = null;
  const typert = state.context?.get("typert") as {
    register?: (contribution: unknown) => () => void;
    subscribe?: (listener: (change: unknown) => void) => () => void;
    beginTransaction?: () => { commit: () => void; rollback: () => void };
  } | undefined;
  if (typert?.subscribe && !state.typertRegistryUnsubscribe) {
    state.typertRegistryUnsubscribe = typert.subscribe((change) => {
      emitPluginEventImpl("typert/registry-changed", change);
    });
  }

  const transaction = typert?.beginTransaction?.();
  const previousRemote = new Map(state.profileRemoteContributions);
  const previousTypert = new Map(state.profileTypertContributions);
  try {
    const [nextRemote, nextTypert] = await Promise.all([
      discoverRemoteImpl(),
      discoverTypertImpl(),
    ]);
    clearProfileArtifacts();
    installProfileArtifacts(nextRemote, nextTypert);
    transaction?.commit();
  } catch (error) {
    try {
      clearProfileArtifacts();
      installProfileArtifacts(
        previousRemote,
        new Map([...previousTypert].map(([packageName, entry]) => [packageName, entry.contribution])),
      );
      transaction?.rollback();
    } catch (rollbackError) {
      transaction?.rollback();
      throw new AggregateError([error, rollbackError], "app-profile: artifact reconciliation and rollback failed");
    }
    throw error;
  }
}
