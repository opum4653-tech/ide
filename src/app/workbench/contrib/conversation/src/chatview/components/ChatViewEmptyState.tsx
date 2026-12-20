/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ArrowUpRight, Compass, ShieldCheck, Sparkles, Wrench } from "lucide-react";

export interface ChatViewEmptyStateProps {
  cwd?: string;
  onSelectPrompt?: (prompt: string) => void;
}

function projectLabelFromCwd(cwd?: string): string {
  const cleaned = typeof cwd === "string" ? cwd.replace(/[\\/]+$/, "") : "";
  if (!cleaned) return "this project";
  const parts = cleaned.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || "this project";
}

export function ChatViewEmptyState({ cwd, onSelectPrompt }: ChatViewEmptyStateProps = {}) {
  const project = projectLabelFromCwd(cwd);
  const starters = [
    {
      id: "arch",
      icon: Compass,
      label: `Summarize ${project} architecture and entry points`,
      prompt: `Summarize the ${project} architecture, main entry points, and core modules concisely.`,
    },
    {
      id: "safety",
      icon: ShieldCheck,
      label: `Review ${project} IPC, path & secret handling safety`,
      prompt: `Review ${project} for IPC validation, path boundary enforcement, and secret handling safety.`,
    },
    {
      id: "edge-cases",
      icon: Wrench,
      label: `Find fragile edge cases & error-handling gaps in ${project}`,
      prompt: `Identify fragile edge cases, race conditions, and unhandled error paths in ${project}.`,
    },
    {
      id: "tests",
      icon: Sparkles,
      label: `Identify high-leverage tests & cleanup targets in ${project}`,
      prompt: `Suggest the highest-leverage tests and code cleanup targets in ${project}.`,
    },
  ];

  return (
    <div className="chatview__empty-state" role="status">
      <h2 className="chatview__empty-state-title">What would you like to work on?</h2>
      <p className="chatview__empty-state-subtitle">
        Describe a task, ask a question, or explore your project.
      </p>
      {onSelectPrompt && (
        <ul className="chatview__empty-starters" aria-label="Starter prompts">
          {starters.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className="chatview__empty-starter"
                  onClick={() => onSelectPrompt(item.prompt)}
                >
                  <Icon className="chatview__empty-starter-icon" size={16} aria-hidden="true" />
                  <span className="chatview__empty-starter-label">{item.label}</span>
                  <ArrowUpRight className="chatview__empty-starter-arrow" size={14} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="chatview__empty-state-hint">
        Type <kbd>@</kbd> to reference files or <kbd>/</kbd> for commands
      </p>
    </div>
  );
}
