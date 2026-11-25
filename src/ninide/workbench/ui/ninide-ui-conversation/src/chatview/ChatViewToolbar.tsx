 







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

  if (activityBarHost) {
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

  return (
    <div
      className="chatview__toolbar chatview__toolbar--fallback chatview__toolbar--vertical"
      role="toolbar"
      aria-label="Conversation tools"
    >
      {buttonEls}
    </div>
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
    label: `Session artifacts (${props.artifactCount})`,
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
    label: props.canvasCount > 0 ? `Canvas (${props.canvasCount})` : "Canvas (⌘ ⇧ C)",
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
    label: "Find in the current conversation (Ctrl/Cmd+F)",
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
    label: "Session file changes",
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
    label: "Subagent runtime",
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
    label: "Team status",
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
    label: "Workspace file tree",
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
    label: "Web preview",
    icon: <Globe size={15} strokeWidth={1.75} />,
  };
}
