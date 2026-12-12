/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useState } from "react";
import { invoke } from "@app/platform/electron-api";

export type HomeInteractionMode = "chat" | "task";

export interface HomeSuggestionItem {
  id: string;
  label: string;
  prompt: string;
  mode: HomeInteractionMode;
  kind: "architecture" | "debug" | "security" | "task";
}

interface RepoMapSummaryResponse {
  files?: Array<{ relativePath?: string; symbols?: number }>;
}

interface BrainScoreSummary {
  scorerId?: string;
  score?: number;
  summary?: string;
  metadataJson?: string;
}

function workspaceDisplayName(cwd?: string): string {
  const clean = (cwd ?? "").trim().replace(/[\\/]+$/, "");
  if (!clean) return "this project";
  const parts = clean.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || "this project";
}

export function buildDynamicHomeSuggestions(opts: {
  cwd?: string;
  repoFiles: readonly string[];
  scores: readonly BrainScoreSummary[];
  interactionMode: HomeInteractionMode;
}): HomeSuggestionItem[] {
  const project = workspaceDisplayName(opts.cwd);
  const topFile = opts.repoFiles[0];
  const secondFile = opts.repoFiles[1];
  const failingScore = opts.scores.find((s) => typeof s.score === "number" && s.score < 0.7 && s.summary);

  if (!opts.cwd || !opts.cwd.trim()) {
    return opts.interactionMode === "task"
      ? [
          {
            id: "starter-task-scaffold",
            label: "Audit workspace dependencies and type safety",
            prompt: "Inspect workspace structure, dependencies, and run type/test diagnostics.",
            mode: "task",
            kind: "task",
          },
          {
            id: "starter-task-tests",
            label: "Identify missing unit tests and add verification coverage",
            prompt: "Find core logic lacking automated test coverage and implement targeted tests.",
            mode: "task",
            kind: "task",
          },
          {
            id: "starter-task-security",
            label: "Run security and permission boundary review",
            prompt: "Audit filesystem, shell, IPC, and secret handling boundaries across the codebase.",
            mode: "task",
            kind: "security",
          },
          {
            id: "starter-task-perf",
            label: "Find architectural bottlenecks and cleanup targets",
            prompt: "Analyze modularity, startup paths, and propose high-leverage performance or cleanup fixes.",
            mode: "task",
            kind: "debug",
          },
        ]
      : [
          {
            id: "starter-chat-map",
            label: "Explain overall architecture and key data flows",
            prompt: "Map out the entry points, core modules, and primary runtime data flows.",
            mode: "chat",
            kind: "architecture",
          },
          {
            id: "starter-chat-security",
            label: "Review IPC, path & secret handling safety",
            prompt: "Review filesystem path validation, command execution, IPC allowlists, and credential handling.",
            mode: "chat",
            kind: "security",
          },
          {
            id: "starter-chat-debug",
            label: "Trace recent changes and potential edge cases",
            prompt: "Review recent code paths and identify subtle edge cases or error-handling gaps.",
            mode: "chat",
            kind: "debug",
          },
          {
            id: "starter-chat-review",
            label: "Suggest highest-leverage cleanup improvements",
            prompt: "Analyze modularity and propose targeted maintainability improvements.",
            mode: "chat",
            kind: "task",
          },
        ];
  }

  const out: HomeSuggestionItem[] = [];
  if (opts.interactionMode === "task") {
    if (failingScore?.summary) {
      out.push({
        id: "brain-score-recovery",
        label: `Investigate & fix recent check issue: ${failingScore.summary.slice(0, 48)}`,
        prompt: `Investigate the recurring verification issue (${failingScore.summary}) in ${project}, fix the root cause, and run checks.`,
        mode: "task",
        kind: "debug",
      });
    }
    if (topFile) {
      out.push({
        id: "task-test-topfile",
        label: `Add edge-case tests & harden ${topFile}`,
        prompt: `Read ${topFile}${secondFile ? ` and ${secondFile}` : ""}, identify fragile edge cases, add regression tests, and verify passing checks.`,
        mode: "task",
        kind: "task",
      });
    }
    out.push({
      id: "task-security-audit",
      label: `Audit security boundaries & type checks in ${project}`,
      prompt: `Run impact analysis across ${project}, audit path/command/IPC validation boundaries, and verify typecheck and tests pass.`,
      mode: "task",
      kind: "security",
    });
    out.push({
      id: "task-verify-build",
      label: `Verify full build & resolve warnings in ${project}`,
      prompt: `Run project typecheck, linter, and unit test suite in ${project}, fix any failing checks, and summarize results.`,
      mode: "task",
      kind: "task",
    });
    if (out.length < 4) {
      out.push({
        id: "task-cleanup-refactor",
        label: `Audit modularity & simplify hotspots in ${project}`,
        prompt: `Inspect large modules and duplicated logic in ${project}, and propose or apply safe targeted refactors.`,
        mode: "task",
        kind: "architecture",
      });
    }
  } else {
    if (topFile && secondFile) {
      out.push({
        id: "chat-architecture-pair",
        label: `Explain how ${topFile} interacts with ${secondFile}`,
        prompt: `Trace the architecture and runtime call flow connecting ${topFile} and ${secondFile} in ${project}.`,
        mode: "chat",
        kind: "architecture",
      });
    } else if (topFile) {
      out.push({
        id: "chat-architecture-file",
        label: `Walk through ${topFile} responsibilities`,
        prompt: `Explain the responsibilities, inputs, side effects, and dependencies of ${topFile} in ${project}.`,
        mode: "chat",
        kind: "architecture",
      });
    } else {
      out.push({
        id: "chat-architecture-root",
        label: `Summarize ${project} architecture and entry points`,
        prompt: `Explore ${project} and summarize its core modules, entry points, and state management.`,
        mode: "chat",
        kind: "architecture",
      });
    }
    out.push({
      id: "chat-security-review",
      label: `Review ${project} IPC, path & secret handling safety`,
      prompt: `Review ${project} for path traversal, command execution safety, and credential handling.`,
      mode: "chat",
      kind: "security",
    });
    if (failingScore?.summary) {
      out.push({
        id: "chat-score-diagnose",
        label: `Explain cause of recent failure: ${failingScore.summary.slice(0, 44)}`,
        prompt: `Analyze why this verification check flagged an issue: "${failingScore.summary}".`,
        mode: "chat",
        kind: "debug",
      });
    } else {
      out.push({
        id: "chat-debug-edgecases",
        label: `Find fragile edge cases & error-handling gaps in ${project}`,
        prompt: `Inspect ${project} for race conditions, unhandled rejections, and boundary-check gaps.`,
        mode: "chat",
        kind: "debug",
      });
    }
    out.push({
      id: "chat-test-coverage",
      label: `Identify high-leverage tests & cleanup targets in ${project}`,
      prompt: `Review ${project} for untested critical paths, type safety gaps, and modular cleanup opportunities.`,
      mode: "chat",
      kind: "task",
    });
  }

  return out.slice(0, 4);
}

export function useHomeSuggestions(cwd: string | undefined, interactionMode: HomeInteractionMode): {
  suggestions: HomeSuggestionItem[];
} {
  const [repoFiles, setRepoFiles] = useState<string[]>([]);
  const [scores, setScores] = useState<BrainScoreSummary[]>([]);

  useEffect(() => {
    let active = true;
    const cleanCwd = (cwd ?? "").trim();
    if (!cleanCwd) {
      setRepoFiles([]);
    } else {
      void invoke<RepoMapSummaryResponse>("repomap:summary", {
        cwd: cleanCwd,
        fast: true,
        maxFiles: 10,
      })
        .then((res) => {
          if (!active) return;
          const files = (res?.files ?? [])
            .map((f) => f.relativePath?.trim() ?? "")
            .filter(Boolean);
          setRepoFiles(files);
        })
        .catch(() => {
          if (active) setRepoFiles([]);
        });
    }

    void invoke<BrainScoreSummary[]>("app:channel", {
      channel: "brain",
      command: "listScores",
      arg: { limit: 6 },
    })
      .then((res) => {
        if (active && Array.isArray(res)) setScores(res);
      })
      .catch(() => {
        if (active) setScores([]);
      });

    return () => {
      active = false;
    };
  }, [cwd]);

  const suggestions = useMemo(
    () => buildDynamicHomeSuggestions({ cwd, repoFiles, scores, interactionMode }),
    [cwd, repoFiles, scores, interactionMode],
  );

  return { suggestions };
}
