/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ReactNode } from "react";
import {
  Archive,
  Bot,
  Brain,
  FileText,
  GitBranch,
  MessageSquare,
  Puzzle,
  Tag,
} from "lucide-react";

export interface BranchNode {
  id: string;
  parentId: string | null;
  branch: string;
  summary?: string;
  createdAt: string;
  children: BranchNode[];
}

export interface BranchNavigatorProps {
   
  tree: BranchNode[];
   
  activeId?: string;
   
  onSelect?: (id: string) => void;
  className?: string;
}

export function branchLabel(branch: string): { label: string; icon: ReactNode } {
  switch (branch) {
    case "message":
      return { label: "Message", icon: <MessageSquare size={14} /> };
    case "compaction":
      return { label: "Compaction", icon: <Archive size={14} /> };
    case "branch_summary":
      return { label: "Branch", icon: <GitBranch size={14} /> };
    case "model_change":
      return { label: "Model", icon: <Bot size={14} /> };
    case "thinking_level_change":
      return { label: "Thinking", icon: <Brain size={14} /> };
    case "custom":
      return { label: "Custom", icon: <Puzzle size={14} /> };
    case "custom_message":
      return { label: "Extension message", icon: <Puzzle size={14} /> };
    case "label":
      return { label: "Label", icon: <Tag size={14} /> };
    case "session_info":
      return { label: "Session", icon: <FileText size={14} /> };
    default:
      return { label: branch, icon: "•" };
  }
}

export function BranchNavigator({ tree, activeId, onSelect, className }: BranchNavigatorProps) {
  if (tree.length === 0) return null;

  return (
    <div
      className={"branch-navigator" + (className ? ` ${className}` : "")}
      role="tree"
      aria-label="Conversation branch navigation"
      data-testid="branch-navigator"
    >
      {tree.map((node) => (
        <BranchNodeView key={node.id} node={node} depth={0} activeId={activeId} onSelect={onSelect} />
      ))}
    </div>
  );
}

function BranchNodeView({
  node,
  depth,
  activeId,
  onSelect,
}: {
  node: BranchNode;
  depth: number;
  activeId?: string;
  onSelect?: (id: string) => void;
}) {
  const active = node.id === activeId;
  const { label, icon } = branchLabel(node.branch);
  return (
    <div className="branch-navigator__node" role="treeitem" aria-selected={active || undefined}>
      <button
        type="button"
        className={"branch-navigator__node-button" + (active ? " branch-navigator__node-button--active" : "")}
        style={{ paddingLeft: `${8 + depth * 16}px` }}
        onClick={() => onSelect?.(node.id)}
        data-testid={`branch-node-${node.id}`}
        title={node.summary ?? label}
      >
        <span className="branch-navigator__node-icon" aria-hidden="true">{icon}</span>
        <span className="branch-navigator__node-label">{label}</span>
        {node.summary ? <span className="branch-navigator__node-summary">{node.summary}</span> : null}
      </button>
      {node.children.length > 0 && (
        <div className="branch-navigator__children" role="group">
          {node.children.map((child) => (
            <BranchNodeView key={child.id} node={child} depth={depth + 1} activeId={activeId} onSelect={onSelect} />
          ))}
        </div>
      )}
    </div>
  );
}
