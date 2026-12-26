/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Command } from "cmdk";
import { Plus } from "lucide-react";
import { invoke } from "@app/platform/electronApi";
import { commandsList } from "@app/contract/ninsorAgentClient";
import type { SlashCommand } from "@app/sharedTypes";
import { pluginCommandLabel, type PluginCommandPayload } from "../../controller/pluginCommands";
import { useRendererContributions } from "@/lib/runtime/rendererPluginRuntime";

interface CustomCommandItem {
  name: string;
  description: string;
  template: string;
  scope: "project" | "global";
}

interface SlashCommandsProps {
   
  text: string;
   
  cursor: number;
   
  onPick: (command: string) => void;

  anchorRect?: DOMRect | null;

  pluginCommands?: readonly PluginCommandPayload[];
  cwd?: string;
}

export const NATIVE_PI_COMMANDS: SlashCommand[] = [
  { name: "plan", description: "Toggle plan mode (design the plan before executing)", source: "Pi" },
  { name: "code", description: "Switch from plan mode back to code execution", source: "Pi" },
  { name: "btw", description: "Ask a quick side question without interrupting the active agent", source: "Pi" },
  { name: "goal", description: "Start or inspect an autonomous multi-step goal", source: "Pi" },
  { name: "fork", description: "Fork a new session from the current user message", source: "Pi" },
  { name: "tree", description: "Browse and navigate the session tree (search & bookmarks)", source: "Pi" },
  { name: "label", description: "Add a bookmark label to the current turn", source: "Pi" },
  { name: "compact", description: "Compact the current session context manually", source: "Pi" },
  { name: "reload", description: "Hot-reload extensions, skills, themes, and shortcuts", source: "Pi" },
  { name: "session", description: "Show current session info (id / messages / tokens)", source: "Pi" },
  { name: "output-style", description: "List output styles or switch: /output-style <name>", source: "Pi" },
  { name: "background", description: "Detach this chat to keep it running: /background, /background list, /background open <id>", source: "Pi" },
];

export function SlashCommands({ text, cursor, onPick, anchorRect, pluginCommands, cwd }: SlashCommandsProps) {
  const [commands, setCommands] = useState<SlashCommand[]>([]);
  const [customCommands, setCustomCommands] = useState<CustomCommandItem[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const pluginCommandContributions = useRendererContributions("command");

  const reloadCustom = useCallback(() => {
    const trimmedCwd = typeof cwd === "string" ? cwd.trim() : "";
    void invoke<{ commands?: CustomCommandItem[] }>("commands:list-custom", trimmedCwd ? { cwd: trimmedCwd } : {})
      .then((res) => setCustomCommands(res?.commands ?? []))
      .catch(() => setCustomCommands([]));
  }, [cwd]);

  useEffect(() => {
    commandsList()
      .then(setCommands)
      .catch(() => setCommands([]));
  }, []);

  useEffect(() => {
    reloadCustom();
    const onChanged = () => reloadCustom();
    window.addEventListener("app:custom-commands-changed", onChanged);
    return () => window.removeEventListener("app:custom-commands-changed", onChanged);
  }, [reloadCustom]);

  const { visible, query, matches } = useMemo(() => {
     
    const before = text.slice(0, cursor);
    const wordStart = before.search(/[/\S]*$/);
    if (wordStart === -1) {
      return { visible: false, query: "", matches: [] as SlashCommand[] };
    }
    const word = before.slice(wordStart);
    if (!word.startsWith("/") || word.includes(" ") || word.length < 1) {
      return { visible: false, query: "", matches: [] as SlashCommand[] };
    }
    const q = word.slice(1).toLowerCase();

    const contributionCommands = pluginCommandContributions.flatMap((contribution) => {
      const payload = contribution.payload;
      const raw = payload.command ?? payload.insertText;
      if (typeof raw !== "string") return [];
      const name = raw.replace(/^\//, "").split(/\s/, 1)[0];
      return name ? [{ name, description: payload.description, source: "Plugin", isAdapter: false, pluginContribution: contribution }] : [];
    });
    const sdkCommands = (pluginCommands ?? []).map((command) => ({
      name: command.id,
      description: pluginCommandLabel(command),
      source: "Plugin",
      isAdapter: false,
    }));
    const userCustomCommands = customCommands.map((cmd) => ({
      name: cmd.name,
      description: cmd.description,
      source: cmd.scope === "project" ? "Project" : "Custom",
      customTemplate: cmd.template,
    }));
     
    const available = [
      ...userCustomCommands,
      ...NATIVE_PI_COMMANDS,
      ...commands,
      ...contributionCommands,
      ...sdkCommands,
    ].filter((command, index, list) =>
      list.findIndex((candidate) => candidate.name === command.name) === index,
    );
    const m = available.filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        (c.description ?? "").toLowerCase().includes(q),
    );
    return { visible: m.length > 0 || word.startsWith("/"), query: q, matches: m };
  }, [text, cursor, commands, customCommands, pluginCommandContributions, pluginCommands]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  const virtualAnchorRef = useMemo(
    () => ({
      current: {
        getBoundingClientRect: () => anchorRect ?? new DOMRect(),
      },
    }),
    [anchorRect],
  );

  if (!visible || !anchorRect) return null;

  const visibleMatches = matches.slice(0, 12);

  return (
    <Popover.Root open={visible}>
      <Popover.Anchor virtualRef={virtualAnchorRef} />
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={8}
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          style={{ width: anchorRect.width, zIndex: 1100, outline: "none" }}
        >
          <Command
            className="composer-suggestion-menu"
            shouldFilter={false}
            value={visibleMatches[activeIdx]?.name ?? ""}
            onValueChange={(val) => {
              const idx = visibleMatches.findIndex((m) => m.name === val);
              if (idx >= 0) setActiveIdx(idx);
            }}
            label="Slash commands"
            style={{ maxHeight: "var(--radix-popover-content-available-height, 320px)" }}
          >
            <Command.List className="composer-suggestion-menu__list" label="Slash commands">
              {visibleMatches.map((cmd, idx) => (
                <Command.Item
                  key={cmd.name}
                  value={cmd.name}
                  className={`composer-suggestion-menu__item ${idx === activeIdx ? "composer-suggestion-menu__item--active" : ""}`}
                  onSelect={() => {
                    const customTpl = (cmd as SlashCommand & { customTemplate?: string }).customTemplate;
                    onPick(customTpl ?? `/${cmd.name}`);
                    const contribution = (cmd as SlashCommand & { pluginContribution?: { payload: { onActivate?: () => void } } }).pluginContribution;
                    contribution?.payload.onActivate?.();
                  }}
                  onMouseEnter={() => setActiveIdx(idx)}
                >
                  <span className="composer-suggestion-menu__primary">
                    /{cmd.name}
                  </span>
                  {cmd.description && (
                    <span className="composer-suggestion-menu__secondary">{cmd.description}</span>
                  )}
                  {cmd.source && (
                    <span className="composer-suggestion-menu__meta">{cmd.source}</span>
                  )}
                </Command.Item>
              ))}
              <Command.Item
                value="__create_custom_command__"
                className="composer-suggestion-menu__item composer-suggestion-menu__item--create"
                onSelect={() => {
                  window.dispatchEvent(new CustomEvent("app:open-custom-command-modal", { detail: { initialName: query } }));
                }}
              >
                <Plus size={13} strokeWidth={2} aria-hidden="true" />
                <span className="composer-suggestion-menu__primary">New custom /command</span>
                <span className="composer-suggestion-menu__secondary">Save reusable prompt workflow</span>
              </Command.Item>
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function slashCommandsKeyHandler(
  e: KeyboardEvent,
  matchCount: number,
  activeIdx: number,
  setActiveIdx: (n: number) => void,
  onPickActive: () => void,
): boolean {
  if (matchCount === 0) return false;
  if (e.key === "ArrowDown") {
    e.preventDefault();
    setActiveIdx((activeIdx + 1) % matchCount);
    return true;
  }
  if (e.key === "ArrowUp") {
    e.preventDefault();
    setActiveIdx((activeIdx - 1 + matchCount) % matchCount);
    return true;
  }
  if (e.key === "Enter" || e.key === "Tab") {
    e.preventDefault();
    onPickActive();
    return true;
  }
  return false;
}
