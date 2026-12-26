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
            <Plus size={16} aria-hidden="true" />
          </button>
        </MenuTrigger>

        <MenuPortal>
          <MenuContent
            className="app-dropdown dropdown-menu iam-popover"
            side="top"
            align="start"
            sideOffset={6}
            collisionPadding={{ top: 8, right: 8, bottom: 38, left: 8 }}
            aria-label="Add"
          >
            <MenuGroup className="iam-group">
              <MenuItem
                className="iam-item"
                onSelect={() => {
                  setOpen(false);
                  window.requestAnimationFrame(() => onPickFiles());
                }}
              >
                <span className="iam-item__icon"><Paperclip size={16} /></span>
                <span className="iam-item__label">Add files</span>
              </MenuItem>
              <MenuItem
                className="iam-item"
                onSelect={() => {
                  setOpen(false);
                  window.requestAnimationFrame(() => onPickImages?.());
                }}
              >
                <span className="iam-item__icon"><ImageIcon size={16} /></span>
                <span className="iam-item__label">Add images</span>
              </MenuItem>
            </MenuGroup>

            <MenuSeparator className="iam-divider" />

            <MenuGroup className="iam-group">
              <MenuSub>
                <MenuSubTrigger className="iam-item">
                  <span className="iam-item__icon"><Wand2 size={16} /></span>
                  <span className="iam-item__label">Mode</span>
                  <span className="iam-item__chevron"><ChevronRight size={14} strokeWidth={1.5} /></span>
                </MenuSubTrigger>
                <MenuPortal>
                  <MenuSubContent className="iam-submenu app-dropdown dropdown-menu" sideOffset={6} avoidCollisions collisionPadding={{ top: 8, right: 8, bottom: 16, left: 8 }}>
                    <div className="iam-submenu__scroll">
                      {HOME_MODES.map((m) => (
                        <MenuItem key={m.id} className="iam-sub-item" onSelect={() => onSelectMode?.(m.id)}>
                          <m.icon size={14} />
                          <span>{m.label}</span>
                        </MenuItem>
                      ))}
                    </div>
                  </MenuSubContent>
                </MenuPortal>
              </MenuSub>

              <MenuSub>
                <MenuSubTrigger className="iam-item">
                  <span className="iam-item__icon"><Bot size={16} aria-hidden="true" /></span>
                  <span className="iam-item__label">Experts</span>
                  <span className="iam-item__chevron"><ChevronRight size={14} strokeWidth={1.5} /></span>
                </MenuSubTrigger>
                <MenuPortal>
                  <MenuSubContent className="iam-submenu app-dropdown dropdown-menu" sideOffset={6} avoidCollisions collisionPadding={{ top: 8, right: 8, bottom: 16, left: 8 }}>
                    <div className="iam-submenu__scroll">
                      {experts.length > 0 ? (
                        experts.map((e) => (
                          <MenuItem key={e.path || e.name} className="iam-sub-item" onSelect={() => onSelectExpert?.(e)}>
                            <span className="iam-sub-avatar">{(e.name || "?")[0]}</span>
                            <span className="iam-sub-text">
                              <span className="iam-sub-name">{e.name}</span>
                              {e.description && <span className="iam-sub-desc">{e.description.slice(0, 40)}</span>}
                            </span>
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
                <MenuSubTrigger className="iam-item">
                  <span className="iam-item__icon"><Sparkles size={16} aria-hidden="true" /></span>
                  <span className="iam-item__label">Skills</span>
                  <span className="iam-item__chevron"><ChevronRight size={14} strokeWidth={1.5} /></span>
                </MenuSubTrigger>
                <MenuPortal>
                  <MenuSubContent className="iam-submenu app-dropdown dropdown-menu" sideOffset={6} avoidCollisions collisionPadding={{ top: 8, right: 8, bottom: 16, left: 8 }}>
                    <div className="iam-submenu__scroll">
                      {skills.length > 0 ? (
                        skills.map((s) => (
                          <MenuItem key={s.name} className="iam-sub-item" onSelect={() => onSelectSkill?.(s.name)}>
                            <Sparkles size={14} aria-hidden="true" />
                            <span className="iam-sub-text">
                              <span className="iam-sub-name">{s.displayName || s.name}</span>
                              {s.description && <span className="iam-sub-desc">{s.description.slice(0, 40)}</span>}
                            </span>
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
                <MenuSubTrigger className="iam-item">
                  <span className="iam-item__icon"><Plug size={16} aria-hidden="true" /></span>
                  <span className="iam-item__label">Connectors</span>
                  <span className="iam-item__chevron"><ChevronRight size={14} strokeWidth={1.5} /></span>
                </MenuSubTrigger>
                <MenuPortal>
                  <MenuSubContent className="iam-submenu app-dropdown dropdown-menu" sideOffset={6} avoidCollisions collisionPadding={{ top: 8, right: 8, bottom: 16, left: 8 }}>
                    <div className="iam-submenu__scroll">
                      {CONNECTOR_LIST.slice(0, 8).map((c) => (
                        <MenuItem key={c.id} className="iam-sub-item" onSelect={() => onNavigateConnectors?.()}>
                          <span className="iam-sub-avatar" style={{ background: c.color || "var(--wb-text-tertiary)" }}>
                            {c.name[0]}
                          </span>
                          <span className="iam-sub-name">{c.name}</span>
                        </MenuItem>
                      ))}
                      <MenuItem className="iam-sub-footer" onSelect={() => onNavigateConnectors?.()}>
                        Manage connectors →
                      </MenuItem>
                    </div>
                  </MenuSubContent>
                </MenuPortal>
              </MenuSub>
            </MenuGroup>

            <MenuSeparator className="iam-divider" />

            <MenuGroup className="iam-group">
              <MenuSub>
                <MenuSubTrigger className="iam-item">
                  <span className="iam-item__icon"><Wrench size={16} /></span>
                  <span className="iam-item__label">Tools</span>
                  <span className="iam-item__chevron"><ChevronRight size={14} strokeWidth={1.5} /></span>
                </MenuSubTrigger>
                <MenuPortal>
                  <MenuSubContent className="iam-submenu app-dropdown dropdown-menu" sideOffset={6} avoidCollisions collisionPadding={{ top: 8, right: 8, bottom: 16, left: 8 }}>
                    <div className="iam-submenu__scroll">
                      {tools.length > 0 ? (
                        tools.map((t) => (
                          <div key={t.name} className="iam-sub-item iam-sub-item--readonly" title={t.description}>
                            <span
                              className="iam-sub-avatar"
                              style={{ background: t.source === "pi" ? "var(--wb-accent)" : "var(--wb-text-tertiary)" }}
                            >
                              {t.source === "pi" ? "π" : "OB"}
                            </span>
                            <span className="iam-sub-text">
                              <span className="iam-sub-name">{t.label || t.name}</span>
                              <span className="iam-sub-desc">
                                {t.ninsorAgentPackageHint ? `${t.ninsorAgentPackageHint}` : "app adapter"}
                                {t.description ? ` · ${t.description.slice(0, 36)}` : ""}
                              </span>
                            </span>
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
