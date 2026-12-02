/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createPortal } from "react-dom";
import {
  Bot,
  FileDiff,
  FolderTree,
  Globe,
  ListTodo,
  Package,
  PanelRight,
  Search,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";

export type ToolButtonDescriptor = {
  id: string;
  icon: ReactNode;
  label: string;
  active?: boolean;
  onClick: () => void;
  visible: boolean;
};

export type ChatViewToolbarProps = {
  activityBarHost: HTMLElement | null;
  buttons: ToolButtonDescriptor[];
};

export function ChatViewToolbar({
  activityBarHost,
  buttons,
}: ChatViewToolbarProps) {
  const visibleButtons = buttons.filter((b) => b.visible);
  const buttonEls = visibleButtons.map((b) => (
    <ToolButton
      icon={b.icon}
      label={b.label}
      active={!!b.active}
      onClick={b.onClick}
      key={b.id}
    />
  ));

  if (!activityBarHost) {
    return null;
  }

  return createPortal(
    <div
      className="chatview__toolbar chatview__toolbar--vertical"
      role="toolbar"
      aria-label="Conversation tools"
    >
      {buttonEls}
    </div>,
    activityBarHost,
  );
}

function ToolButton({
  icon,
  label,
  active,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={"chatview__tool-btn" + (active ? " chatview__tool-btn--active" : "")}
      aria-label={label}
      aria-pressed={active}
      title={label}
      onClick={onClick}
    >
      {icon}
      <span className="chatview__tool-label">{label}</span>
    </button>
  );
}

export function defaultPlanButton(props: {
  planCount: number;
  planCompleted: number;
  active: boolean;
  onClick: () => void;
}): ToolButtonDescriptor {
  return {
    id: "plan",
    active: props.active,

    visible: true,
    onClick: props.onClick,
    label: `Plan ${props.planCompleted}/${props.planCount}`,
    icon: <ListTodo size={15} strokeWidth={1.75} />,
  };
}

export function defaultTasksButton(props: {
  taskCount: number;
  taskCompleted: number;
  active: boolean;
   
  label: string;
  onClick: () => void;
}): ToolButtonDescriptor {
  return {
    id: "tasks",
    active: props.active,

    visible: true,
    onClick: props.onClick,
    label: props.label,
    icon: <ListTodo size={15} strokeWidth={1.75} />,
  };
}

export function defaultArtifactsButton(props: {
  artifactCount: number;
  active: boolean;
  onClick: () => void;
}): ToolButtonDescriptor {
  return {
    id: "artifacts",
    active: props.active,
    visible: props.artifactCount > 0,
    onClick: props.onClick,
    label: `Artifacts (${props.artifactCount})`,
    icon: <Package size={15} strokeWidth={1.75} />,
  };
}

export function defaultCanvasButton(props: {
  active: boolean;
  canvasCount: number;
  onClick: () => void;
}): ToolButtonDescriptor {
  return {
    id: "canvas",
    active: props.active,
    visible: true,
    onClick: props.onClick,
    label: props.canvasCount > 0 ? `Canvas (${props.canvasCount})` : "Canvas",
    icon: <PanelRight size={15} strokeWidth={1.75} />,
  };
}

export function defaultFindButton(props: {
  active: boolean;
  hasMessages: boolean;
  onClick: () => void;
}): ToolButtonDescriptor {
  return {
    id: "find",
    active: props.active,
    visible: props.hasMessages,
    onClick: props.onClick,
    label: "Find",
    icon: <Search size={15} strokeWidth={1.75} />,
  };
}

export function defaultFileChangesButton(props: {
  active: boolean;
  hasMessages: boolean;
  onClick: () => void;
}): ToolButtonDescriptor {
  return {
    id: "file-changes",
    active: props.active,
    visible: props.hasMessages,
    onClick: props.onClick,
    label: "Changes",
    icon: <FileDiff size={15} strokeWidth={1.75} />,
  };
}

export function defaultSubagentButton(props: {
  active: boolean;
  hasMessages: boolean;
  onClick: () => void;
}): ToolButtonDescriptor {
  return {
    id: "subagent",
    active: props.active,
    visible: props.hasMessages,
    onClick: props.onClick,
    label: "Subagents",
    icon: <Bot size={15} strokeWidth={1.75} />,
  };
}

export function defaultTeamStatusButton(props: {
  active: boolean;
  hasMessages: boolean;
  onClick: () => void;
}): ToolButtonDescriptor {
  return {
    id: "team-status",
    active: props.active,
    visible: props.hasMessages,
    onClick: props.onClick,
    label: "Teams",
    icon: <Users size={15} strokeWidth={1.75} />,
  };
}

export function defaultFileTreeButton(props: {
  active: boolean;
  hasWorkspace: boolean;
  onClick: () => void;
}): ToolButtonDescriptor {
  return {
    id: "file-tree",
    active: props.active,
    visible: props.hasWorkspace,
    onClick: props.onClick,
    label: "Files",
    icon: <FolderTree size={15} strokeWidth={1.75} />,
  };
}

export function defaultBrowserButton(props: {
  active: boolean;
  onClick: () => void;
}): ToolButtonDescriptor {
  return {
    id: "browser",
    active: props.active,
    visible: true,
    onClick: props.onClick,
    label: "Browser",
    icon: <Globe size={15} strokeWidth={1.75} />,
  };
}
