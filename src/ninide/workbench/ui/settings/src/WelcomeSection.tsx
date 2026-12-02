/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { ArrowRight, Check, Cpu, FolderOpen, KeyRound, MessageSquarePlus, Sparkles } from "lucide-react";
import { useTheme } from "@ninide/ui-theme/client";
import logoMarkUrl from "@/assets/ninide-logo.svg";

export interface WelcomeSectionProps {
  onOpenSettings: () => void;
  onStartChat: (prompt?: string) => void;
  onNavigateConnectors?: () => void;
  onOpenWorkspace?: () => void;
}

export function WelcomeSection({
  onOpenSettings,
  onStartChat,
  onNavigateConnectors,
  onOpenWorkspace,
}: WelcomeSectionProps) {
  const themeService = useTheme();
  const [currentName, setCurrentName] = useState(() => themeService.currentName());
  const [mode, setMode] = useState(() => themeService.mode());

  useEffect(() => {
    const sync = () => {
      setCurrentName(themeService.currentName());
      setMode(themeService.mode());
    };
    return themeService.subscribe(sync);
  }, [themeService]);

  const activeThemeKey =
    mode === "system" ? "system" : currentName === "ninide-dark" ? "dark" : "light";

  return (
    <div className="welcome-page" aria-label="Welcome to NinIDE">
      <div className="welcome-page__inner">
        <header className="welcome-page__header">
          <div className="welcome-page__brand">
            <img className="welcome-page__logo" src={logoMarkUrl} alt="" aria-hidden="true" />
            <div>
              <h1 className="welcome-page__title">NinIDE</h1>
              <p className="welcome-page__subtitle">
                Local-first AI Development Workbench powered by Rust Agent Core
              </p>
            </div>
          </div>
          <button
            type="button"
            className="welcome-page__cta"
            onClick={() => onStartChat()}
          >
            <MessageSquarePlus size={15} />
            <span>Open New Chat</span>
            <ArrowRight size={14} />
          </button>
        </header>

        <div className="welcome-page__columns">
          <div className="welcome-page__col">
            <h2 className="welcome-page__section-title">Start</h2>
            <div className="welcome-page__list">
              {onOpenWorkspace && (
                <button
                  type="button"
                  className="welcome-page__item"
                  onClick={onOpenWorkspace}
                >
                  <FolderOpen size={17} className="welcome-page__item-icon" />
                  <span className="welcome-page__item-body">
                    <span className="welcome-page__item-title">Open Project Folder</span>
                    <span className="welcome-page__item-desc">
                      Index your codebase with AST RepoMap &amp; Symbol Search
                    </span>
                  </span>
                </button>
              )}
              <button
                type="button"
                className="welcome-page__item"
                onClick={onOpenSettings}
              >
                <KeyRound size={17} className="welcome-page__item-icon" />
                <span className="welcome-page__item-body">
                  <span className="welcome-page__item-title">Configure Models &amp; API Keys</span>
                  <span className="welcome-page__item-desc">
                    Connect OpenAI, Anthropic, Gemini, or custom endpoints
                  </span>
                </span>
              </button>
              <button
                type="button"
                className="welcome-page__item"
                onClick={() =>
                  onStartChat("Analyze the architecture and structure of this project.")
                }
              >
                <Sparkles size={17} className="welcome-page__item-icon" />
                <span className="welcome-page__item-body">
                  <span className="welcome-page__item-title">Start Rust Agent Session</span>
                  <span className="welcome-page__item-desc">
                    Launch a multi-agent coding &amp; analysis task
                  </span>
                </span>
              </button>
              {onNavigateConnectors && (
                <button
                  type="button"
                  className="welcome-page__item"
                  onClick={onNavigateConnectors}
                >
                  <Cpu size={17} className="welcome-page__item-icon" />
                  <span className="welcome-page__item-body">
                    <span className="welcome-page__item-title">Agents, Skills &amp; MCP</span>
                    <span className="welcome-page__item-desc">
                      Manage subagent presets and local MCP servers
                    </span>
                  </span>
                </button>
              )}
            </div>
          </div>

          <div className="welcome-page__col">
            <h2 className="welcome-page__section-title">Choose Your Look</h2>
            <div className="home-welcome__themes" role="group" aria-label="Theme selection">
              <button
                type="button"
                className={`home-welcome__theme-card ${activeThemeKey === "dark" ? "is-active" : ""}`}
                onClick={() => themeService.setThemeByName("ninide-dark")}
                aria-pressed={activeThemeKey === "dark"}
              >
                <div className="home-welcome__theme-preview home-welcome__theme-preview--dark" />
                <span className="home-welcome__theme-label">
                  <span>Dark</span>
                  {activeThemeKey === "dark" && <Check size={13} />}
                </span>
              </button>
              <button
                type="button"
                className={`home-welcome__theme-card ${activeThemeKey === "light" ? "is-active" : ""}`}
                onClick={() => themeService.setThemeByName("ninide")}
                aria-pressed={activeThemeKey === "light"}
              >
                <div className="home-welcome__theme-preview home-welcome__theme-preview--light" />
                <span className="home-welcome__theme-label">
                  <span>Light</span>
                  {activeThemeKey === "light" && <Check size={13} />}
                </span>
              </button>
              <button
                type="button"
                className={`home-welcome__theme-card ${activeThemeKey === "system" ? "is-active" : ""}`}
                onClick={() => themeService.setMode("system")}
                aria-pressed={activeThemeKey === "system"}
              >
                <div className="home-welcome__theme-preview home-welcome__theme-preview--system" />
                <span className="home-welcome__theme-label">
                  <span>System</span>
                  {activeThemeKey === "system" && <Check size={13} />}
                </span>
              </button>
            </div>

            <h2 className="welcome-page__section-title" style={{ marginTop: 20 }}>
              NinIDE System
            </h2>
            <div className="welcome-page__cards">
              <div className="home-welcome__walkthrough">
                <span className="home-welcome__walkthrough-title">Rust Multi-Agent Swarm</span>
                <span className="home-welcome__walkthrough-desc">
                  Parallel sub-agents, blackboard coordination, and PageRank AST RepoMap.
                </span>
              </div>
              <div className="home-welcome__walkthrough">
                <span className="home-welcome__walkthrough-title">Safe Patch &amp; Terminal</span>
                <span className="home-welcome__walkthrough-desc">
                  Hashline-verified edits, git worktree isolation, and integrated PTY.
                </span>
              </div>
              <div className="home-welcome__walkthrough">
                <span className="home-welcome__walkthrough-title">Local-First Privacy</span>
                <span className="home-welcome__walkthrough-desc">
                  Sessions, semantic memory, and credentials stay strictly on your machine.
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
