 





import { createPortal } from "react-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import { commandsList } from "@/lib/agent/pi-client";
import type { SlashCommand } from "@ninide/shared-types";
import { pluginCommandLabel, type PluginCommandPayload } from "./plugin-commands";
import { useRendererContributions } from "@/lib/runtime/renderer-plugin-runtime";

interface SlashCommandsProps {
   
  text: string;
   
  cursor: number;
   
  onPick: (command: string) => void;
   



  anchorRect?: DOMRect | null;
   



  pluginCommands?: readonly PluginCommandPayload[];
}

 



export const NATIVE_PI_COMMANDS: SlashCommand[] = [
  { name: "plan", description: "切换计划模式(让 agent 先写计划再执行)", source: "Pi" },
  { name: "fork", description: "从当前用户消息分叉出一个新会话", source: "Pi" },
  { name: "tree", description: "在会话树中浏览/导航(支持搜索和书签)", source: "Pi" },
  { name: "label", description: "为当前轮次添加书签(label)", source: "Pi" },
  { name: "compact", description: "手动压缩当前会话的上下文", source: "Pi" },
  { name: "reload", description: "热重载扩展、技能、主题和快捷键", source: "Pi" },
  { name: "session", description: "显示当前会话信息(id / 消息数 / tokens)", source: "Pi" },
];

export function SlashCommands({ text, cursor, onPick, anchorRect, pluginCommands }: SlashCommandsProps) {
  const [commands, setCommands] = useState<SlashCommand[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const pluginCommandContributions = useRendererContributions("command");
  const loadedRef = useRef(false);

   
  useEffect(() => {
    if (loadedRef.current) return;
    loadedRef.current = true;
    commandsList()
      .then(setCommands)
      .catch(() => setCommands([]));
  }, []);

   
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
      return name ? [{ name, description: payload.description, source: "插件", isAdapter: false, pluginContribution: contribution }] : [];
    });
    const sdkCommands = (pluginCommands ?? []).map((command) => ({
      name: command.id,
      description: pluginCommandLabel(command),
      source: "插件",
      isAdapter: false,
    }));
     
    const available = [...NATIVE_PI_COMMANDS, ...commands, ...contributionCommands, ...sdkCommands].filter((command, index, list) =>
      list.findIndex((candidate) => candidate.name === command.name) === index,
    );
    const m = available.filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        (c.description ?? "").toLowerCase().includes(q),
    );
    return { visible: m.length > 0, query: q, matches: m };
  }, [text, cursor, commands, pluginCommandContributions, pluginCommands]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

   
   
   
   

  if (!visible) return null;

  return createPortal(
    <div
      className="composer-suggestion-menu"
      role="listbox"
      style={
        anchorRect
          ? {
              position: "fixed",
              bottom: Math.max(8, window.innerHeight - anchorRect.top + 8),
              top: "auto",
              left: anchorRect.left,
              width: anchorRect.width,
              right: "auto",
              maxHeight: Math.min(320, Math.max(120, anchorRect.top - 16)),
              zIndex: 1100,
            }
          : undefined
      }
    >
      <ul className="composer-suggestion-menu__list">
        {matches.slice(0, 12).map((cmd, idx) => (
          <li key={cmd.name}>
            <button
              type="button"
              className={`composer-suggestion-menu__item ${idx === activeIdx ? "composer-suggestion-menu__item--active" : ""}`}
              onClick={() => {
                onPick(`/${cmd.name}`);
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
            </button>
          </li>
        ))}
      </ul>
    </div>,
    document.body,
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
