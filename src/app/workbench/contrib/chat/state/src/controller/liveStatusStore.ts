/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { create } from "zustand";

export interface LiveSessionSignal {
  id: string;
  signalType: "hook" | "skill" | "nudge" | "secret_request";
  title?: string;
  detail?: string;
  allowed?: boolean;
  secretPrompt?: {
    requestId: string;
    key: string;
    label: string;
    description?: string;
  };
  timestamp: number;
}

export interface LiveStatusState {
  permissionMode: string | null;
  mcpStatus: unknown;
  mcpVersion: number;
  folderTrustVersion: number;
  folderTrustByCwd: Record<string, boolean>;
  fsVersion: number;
  lastFsChangedCwd: string | null;
  lastFsChangedPath: string | null;
  gitVersion: number;
  lastGitChangedCwd: string | null;
  sessionsVersion: number;
  diagnosticsVersion: number;
  lastIncident: unknown;
  authVersion: number;
  providersVersion: number;
  slotsVersion: number;
  defaultsVersion: number;
  pluginsVersion: number;
  commandsVersion: number;
  memoryVersion: number;
  agentsVersion: number;
  auditVersion: number;
  policyVersion: number;
  notifyChannelsVersion: number;
  calendarVersion: number;
  browserAppVersion: number;
  signalsBySession: Record<string, LiveSessionSignal[]>;
  setPermissionMode: (mode: string | null) => void;
  setMcpStatus: (status: unknown) => void;
  setFolderTrust: (cwd: string, trusted: boolean) => void;
  bumpFolderTrust: () => void;
  bumpFsChange: (cwd?: string | null, relPath?: string | null) => void;
  bumpGitChange: (cwd?: string | null) => void;
  bumpSessions: () => void;
  recordIncident: (incident: unknown) => void;
  bumpAuth: () => void;
  bumpProviders: () => void;
  bumpSlots: () => void;
  bumpDefaults: () => void;
  bumpPlugins: () => void;
  bumpCommands: () => void;
  bumpMemory: () => void;
  bumpAgents: () => void;
  bumpAudit: () => void;
  bumpPolicy: () => void;
  bumpNotifyChannels: () => void;
  bumpCalendar: () => void;
  bumpBrowserApp: () => void;
  pushSignal: (sessionId: string, signal: Omit<LiveSessionSignal, "id" | "timestamp">) => void;
  clearSignals: (sessionId: string) => void;
}

export const useLiveStatusStore = create<LiveStatusState>((set) => ({
  permissionMode: null,
  mcpStatus: null,
  mcpVersion: 0,
  folderTrustVersion: 0,
  folderTrustByCwd: {},
  fsVersion: 0,
  lastFsChangedCwd: null,
  lastFsChangedPath: null,
  gitVersion: 0,
  lastGitChangedCwd: null,
  sessionsVersion: 0,
  diagnosticsVersion: 0,
  lastIncident: null,
  authVersion: 0,
  providersVersion: 0,
  slotsVersion: 0,
  defaultsVersion: 0,
  pluginsVersion: 0,
  commandsVersion: 0,
  memoryVersion: 0,
  agentsVersion: 0,
  auditVersion: 0,
  policyVersion: 0,
  notifyChannelsVersion: 0,
  calendarVersion: 0,
  browserAppVersion: 0,
  signalsBySession: {},

  setPermissionMode: (mode) => set({ permissionMode: mode }),
  setMcpStatus: (status) => set((s) => ({ mcpStatus: status, mcpVersion: s.mcpVersion + 1 })),
  setFolderTrust: (cwd, trusted) =>
    set((s) => ({
      folderTrustByCwd: { ...s.folderTrustByCwd, [cwd]: trusted },
      folderTrustVersion: s.folderTrustVersion + 1,
    })),
  bumpFolderTrust: () => set((s) => ({ folderTrustVersion: s.folderTrustVersion + 1 })),
  bumpFsChange: (cwd, relPath) =>
    set((s) => ({
      fsVersion: s.fsVersion + 1,
      lastFsChangedCwd: cwd ?? s.lastFsChangedCwd,
      lastFsChangedPath: relPath ?? null,
    })),
  bumpGitChange: (cwd) =>
    set((s) => ({
      gitVersion: s.gitVersion + 1,
      lastGitChangedCwd: cwd ?? s.lastGitChangedCwd,
    })),
  bumpSessions: () => set((s) => ({ sessionsVersion: s.sessionsVersion + 1 })),
  recordIncident: (incident) =>
    set((s) => ({ lastIncident: incident, diagnosticsVersion: s.diagnosticsVersion + 1 })),
  bumpAuth: () => set((s) => ({ authVersion: s.authVersion + 1 })),
  bumpProviders: () => set((s) => ({ providersVersion: s.providersVersion + 1 })),
  bumpSlots: () => set((s) => ({ slotsVersion: s.slotsVersion + 1 })),
  bumpDefaults: () => set((s) => ({ defaultsVersion: s.defaultsVersion + 1 })),
  bumpPlugins: () => set((s) => ({ pluginsVersion: s.pluginsVersion + 1 })),
  bumpCommands: () => set((s) => ({ commandsVersion: s.commandsVersion + 1 })),
  bumpMemory: () => set((s) => ({ memoryVersion: s.memoryVersion + 1 })),
  bumpAgents: () => set((s) => ({ agentsVersion: s.agentsVersion + 1 })),
  bumpAudit: () => set((s) => ({ auditVersion: s.auditVersion + 1 })),
  bumpPolicy: () => set((s) => ({ policyVersion: s.policyVersion + 1 })),
  bumpNotifyChannels: () => set((s) => ({ notifyChannelsVersion: s.notifyChannelsVersion + 1 })),
  bumpCalendar: () => set((s) => ({ calendarVersion: s.calendarVersion + 1 })),
  bumpBrowserApp: () => set((s) => ({ browserAppVersion: s.browserAppVersion + 1 })),
  pushSignal: (sessionId, signal) =>
    set((s) => {
      if (!sessionId) return s;
      const prev = s.signalsBySession[sessionId] ?? [];
      const item: LiveSessionSignal = {
        ...signal,
        id: `sig-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: Date.now(),
      };
      return {
        signalsBySession: {
          ...s.signalsBySession,
          [sessionId]: [...prev, item].slice(-12),
        },
      };
    }),
  clearSignals: (sessionId) =>
    set((s) => {
      if (!s.signalsBySession[sessionId]?.length) return s;
      const next = { ...s.signalsBySession };
      delete next[sessionId];
      return { signalsBySession: next };
    }),
}));
