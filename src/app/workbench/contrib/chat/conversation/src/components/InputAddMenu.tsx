/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { skillsList, agentsList, agentToolsList, type AgentToolDescriptor } from "@app/contract/ninsorAgentClient";
import { CONNECTOR_LIST } from "../parts/connectorsCatalog";
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuItem,
  MenuPortal,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from "@app/primitives";
import { HOME_MODES, type HomeModeId } from "@app/shared";
import { Bot, Paperclip, Plug, Plus, ChevronRight, Sparkles, Wand2, Image as ImageIcon, Wrench } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { AgentEntry, SkillInfo } from "@app/sharedTypes";

interface InputAddMenuProps {
  onPickFiles: () => void;
  onPickImages?: () => void;
  onSelectMode?: (modeId: HomeModeId) => void;
  onSelectExpert?: (agent: AgentEntry) => void;
  onSelectSkill?: (skillName: string) => void;
  onNavigateConnectors?: () => void;
}

export function InputAddMenu({
  onPickFiles,
  onPickImages,
  onSelectMode,
  onSelectExpert,
  onSelectSkill,
  onNavigateConnectors,
}: InputAddMenuProps) {
  const [open, setOpen] = useState(false);
  const [experts, setExperts] = useState<AgentEntry[]>([]);
  const [skills, setSkills] = useState<SkillInfo[]>([]);
  const [tools, setTools] = useState<AgentToolDescriptor[]>([]);
  const [dataLoaded, setDataLoaded] = useState(false);

  const loadData = useCallback(async () => {
    if (dataLoaded) return;
    setDataLoaded(true);
    try {
      const [e, s, t] = await Promise.all([
        agentsList().catch(() => [] as AgentEntry[]),
        skillsList().catch(() => [] as SkillInfo[]),
        agentToolsList().catch(() => [] as AgentToolDescriptor[]),
      ]);
      setExperts(e);
      setSkills(s.filter((sk) => sk.enabled));
      setTools(t);
    } catch {
      // Non-fatal: submenu displays empty state
    }
  }, [dataLoaded]);

  useEffect(() => {
    if (open && !dataLoaded) void loadData();
  }, [open, dataLoaded, loadData]);

  return (
    <div className="iam-wrap">
      <Menu open={open} onOpenChange={setOpen}>
        <MenuTrigger asChild>
          <button
            type="button"
            className="wb-composer__add"
            aria-label="Add"
            title="Add files, mode, experts, skills, or connectors"
          >
            <Plus size={15} strokeWidth={1.85} aria-hidden="true" />
          </button>
        </MenuTrigger>

        <MenuPortal>
          <MenuContent
            className="app-dropdown"
            side="top"
            align="start"
            sideOffset={6}
            collisionPadding={{ top: 8, right: 8, bottom: 38, left: 8 }}
            aria-label="Add"
          >
            <MenuGroup className="iam-group">
              <MenuItem
                className="app-dropdown__item"
                onSelect={() => {
                  setOpen(false);
                  window.requestAnimationFrame(() => onPickFiles());
                }}
              >
                <span className="app-dropdown__item-icon"><Paperclip size={16} strokeWidth={1.75} /></span>
                <span className="app-dropdown__item-label">Add files</span>
              </MenuItem>
              <MenuItem
                className="app-dropdown__item"
                onSelect={() => {
                  setOpen(false);
                  window.requestAnimationFrame(() => onPickImages?.());
                }}
              >
                <span className="app-dropdown__item-icon"><ImageIcon size={16} strokeWidth={1.75} /></span>
                <span className="app-dropdown__item-label">Add images</span>
              </MenuItem>
            </MenuGroup>

            <MenuSeparator className="app-dropdown__divider" />

            <MenuGroup className="iam-group">
              <MenuSub>
                <MenuSubTrigger className="app-dropdown__item">
                  <span className="app-dropdown__item-icon"><Wand2 size={16} strokeWidth={1.75} /></span>
                  <span className="app-dropdown__item-label">Mode</span>
                  <span className="app-dropdown__item-meta"><ChevronRight size={14} strokeWidth={1.75} /></span>
                </MenuSubTrigger>
                <MenuPortal>
                  <MenuSubContent className="app-dropdown" sideOffset={6} avoidCollisions collisionPadding={{ top: 8, right: 8, bottom: 16, left: 8 }}>
                    <div className="iam-submenu__scroll">
                      {HOME_MODES.map((m) => (
                        <MenuItem key={m.id} className="app-dropdown__item" onSelect={() => onSelectMode?.(m.id)}>
                          <span className="app-dropdown__item-icon"><m.icon size={15} strokeWidth={1.75} /></span>
                          <span className="app-dropdown__item-label">{m.label}</span>
                        </MenuItem>
                      ))}
                    </div>
                  </MenuSubContent>
                </MenuPortal>
              </MenuSub>

              <MenuSub>
                <MenuSubTrigger className="app-dropdown__item">
                  <span className="app-dropdown__item-icon"><Bot size={16} strokeWidth={1.75} aria-hidden="true" /></span>
                  <span className="app-dropdown__item-label">Experts</span>
                  <span className="app-dropdown__item-meta"><ChevronRight size={14} strokeWidth={1.75} /></span>
                </MenuSubTrigger>
                <MenuPortal>
                  <MenuSubContent className="app-dropdown" sideOffset={6} avoidCollisions collisionPadding={{ top: 8, right: 8, bottom: 16, left: 8 }}>
                    <div className="iam-submenu__scroll">
                      {experts.length > 0 ? (
                        experts.map((e) => (
                          <MenuItem key={e.path || e.name} className="app-dropdown__item" title={e.description || e.name} onSelect={() => onSelectExpert?.(e)}>
                            <span className="iam-sub-avatar">{(e.name || "?")[0]}</span>
                            <span className="app-dropdown__item-label">{e.name}</span>
                          </MenuItem>
                        ))
                      ) : (
                        <div className="iam-sub-empty">No experts installed</div>
                      )}
                    </div>
                  </MenuSubContent>
                </MenuPortal>
              </MenuSub>

              <MenuSub>
                <MenuSubTrigger className="app-dropdown__item">
                  <span className="app-dropdown__item-icon"><Sparkles size={16} strokeWidth={1.75} aria-hidden="true" /></span>
                  <span className="app-dropdown__item-label">Skills</span>
                  <span className="app-dropdown__item-meta"><ChevronRight size={14} strokeWidth={1.75} /></span>
                </MenuSubTrigger>
                <MenuPortal>
                  <MenuSubContent className="app-dropdown" sideOffset={6} avoidCollisions collisionPadding={{ top: 8, right: 8, bottom: 16, left: 8 }}>
                    <div className="iam-submenu__scroll">
                      {skills.length > 0 ? (
                        skills.map((s) => (
                          <MenuItem key={s.name} className="app-dropdown__item" title={s.description || s.displayName || s.name} onSelect={() => onSelectSkill?.(s.name)}>
                            <span className="app-dropdown__item-icon"><Sparkles size={15} strokeWidth={1.75} aria-hidden="true" /></span>
                            <span className="app-dropdown__item-label">{s.displayName || s.name}</span>
                          </MenuItem>
                        ))
                      ) : (
                        <div className="iam-sub-empty">No skills enabled</div>
                      )}
                    </div>
                  </MenuSubContent>
                </MenuPortal>
              </MenuSub>

              <MenuSub>
                <MenuSubTrigger className="app-dropdown__item">
                  <span className="app-dropdown__item-icon"><Plug size={16} strokeWidth={1.75} aria-hidden="true" /></span>
                  <span className="app-dropdown__item-label">Connectors</span>
                  <span className="app-dropdown__item-meta"><ChevronRight size={14} strokeWidth={1.75} /></span>
                </MenuSubTrigger>
                <MenuPortal>
                  <MenuSubContent className="app-dropdown" sideOffset={6} avoidCollisions collisionPadding={{ top: 8, right: 8, bottom: 16, left: 8 }}>
                    <div className="iam-submenu__scroll">
                      {CONNECTOR_LIST.slice(0, 8).map((c) => (
                        <MenuItem key={c.id} className="app-dropdown__item" onSelect={() => onNavigateConnectors?.()}>
                          <span className="iam-sub-avatar" style={{ background: c.color || "var(--wb-text-tertiary)" }}>
                            {c.name[0]}
                          </span>
                          <span className="app-dropdown__item-label">{c.name}</span>
                        </MenuItem>
                      ))}
                      <MenuItem className="app-dropdown__item" onSelect={() => onNavigateConnectors?.()}>
                        <span className="app-dropdown__item-label">Manage connectors</span>
                        <span className="app-dropdown__item-meta" aria-hidden="true">→</span>
                      </MenuItem>
                    </div>
                  </MenuSubContent>
                </MenuPortal>
              </MenuSub>
            </MenuGroup>

            <MenuSeparator className="app-dropdown__divider" />

            <MenuGroup className="iam-group">
              <MenuSub>
                <MenuSubTrigger className="app-dropdown__item">
                  <span className="app-dropdown__item-icon"><Wrench size={16} strokeWidth={1.75} /></span>
                  <span className="app-dropdown__item-label">Tools</span>
                  <span className="app-dropdown__item-meta"><ChevronRight size={14} strokeWidth={1.75} /></span>
                </MenuSubTrigger>
                <MenuPortal>
                  <MenuSubContent className="app-dropdown" sideOffset={6} avoidCollisions collisionPadding={{ top: 8, right: 8, bottom: 16, left: 8 }}>
                    <div className="iam-submenu__scroll">
                      {tools.length > 0 ? (
                        tools.map((t) => (
                          <div key={t.name} className="app-dropdown__item" title={t.description}>
                            <span
                              className={`iam-sub-avatar ${t.source === "pi" ? "iam-sub-avatar--pi" : "iam-sub-avatar--default"}`}
                            >
                              {t.source === "pi" ? "π" : "OB"}
                            </span>
                            <span className="app-dropdown__item-label">{t.label || t.name}</span>
                          </div>
                        ))
                      ) : (
                        <div className="iam-sub-empty">No tools available</div>
                      )}
                    </div>
                  </MenuSubContent>
                </MenuPortal>
              </MenuSub>
            </MenuGroup>
          </MenuContent>
        </MenuPortal>
      </Menu>
    </div>
  );
}
