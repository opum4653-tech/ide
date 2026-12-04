/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { RemoteContribution } from "../../../../harness/remoteDispatch";
import { deepSeekCapabilityDefinitions } from "../../../../deepseek/deepseekCapabilities";
import type { TypertHostContribution } from "@ninide/plugin-host";

export type ProfileTypertRegistration = {
  contribution: TypertHostContribution;
  dispose: () => void;
  remoteDispose?: () => void;
};

export function normalizePublishedRemoteContribution(contribution: RemoteContribution): RemoteContribution {
  const definition = deepSeekCapabilityDefinitions.find((candidate) => candidate.packageName === contribution.package);
  if (!definition) return contribution;
  const descriptors = [...contribution.descriptors];
  const endpoints = new Set(descriptors.map((descriptor) => `${descriptor.namespace}/${descriptor.method}`));
  for (const descriptor of [...descriptors]) {
    const remoteExportMatch = /^remoteExport([A-Z][A-Za-z0-9_$.-]*)$/.exec(descriptor.method);
    const canonicalMethod = remoteExportMatch
      ? `${remoteExportMatch[1]![0]!.toLowerCase()}${remoteExportMatch[1]!.slice(1)}`
      : descriptor.implementation?.startsWith("remoteExport")
        ? descriptor.implementation.replace(/^remoteExport([A-Z])/, (_, first: string) => first.toLowerCase())
        : undefined;
    if (!canonicalMethod || !definition.methods.includes(canonicalMethod)) continue;
    const canonical = { ...descriptor, method: canonicalMethod, implementation: canonicalMethod, service: definition.serviceKey };
    const canonicalEndpoint = `${canonical.namespace}/${canonical.method}`;
    const existingCanonical = descriptors.find((candidate) => `${candidate.namespace}/${candidate.method}` === canonicalEndpoint);
    if (existingCanonical) {
      Object.assign(existingCanonical, { implementation: canonicalMethod, service: definition.serviceKey });
    } else {
      descriptors.push(canonical);
      endpoints.add(canonicalEndpoint);
    }
    const alias = { ...descriptor, implementation: canonicalMethod, service: definition.serviceKey };
    const aliasEndpoint = `${alias.namespace}/${alias.method}`;
    if (!endpoints.has(aliasEndpoint)) {
      descriptors.push(alias);
      endpoints.add(aliasEndpoint);
    } else {
      const existingAlias = descriptors.find((candidate) => `${candidate.namespace}/${candidate.method}` === aliasEndpoint);
      if (existingAlias) Object.assign(existingAlias, { implementation: canonicalMethod, service: definition.serviceKey });
    }
  }
  return { ...contribution, descriptors };
}

export function disposeProfileTypertRegistrations(registrations: Iterable<ProfileTypertRegistration>): void {
  for (const entry of [...registrations].reverse()) {
    entry.remoteDispose?.();
    entry.dispose();
  }
}
