/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from "@ninide/nls";
import type { ToolCallView } from "@ninide/ui-state/session-store";

export type ToolRenderer =
  | "default"  
  | "command"  
  | "edit"  
  | "read"  
  | "search"  
  | "task"  
  | "defer-execute"  
  | "send-message"  
  | "image-gen"  
  | "visualizer"  
  | "team-create"  
  | "team-delete"
  | "team-status"  
  | "agent-mail"
  | "specialist"  
  | "unknown";

const RENDERER_MAP: Array<{ test: RegExp; renderer: ToolRenderer }> = [
  { test: /^(run_terminal_command|bash|execute_command|shell|terminal|apply_command)$/i, renderer: "command" },
  { test: /^(edit|write|write_file|edit_file|multi_edit|apply_patch)$/i, renderer: "edit" },
  { test: /^(read_file|read|list_dir|ls|grep|glob)$/i, renderer: "read" },
  { test: /^(web_search|web_fetch|search)$/i, renderer: "search" },

  { test: /^task$/i, renderer: "task" },
  { test: /defer/i, renderer: "defer-execute" },
  { test: /^(send_message|notify|post_message)$/i, renderer: "send-message" },
  { test: /^(image_gen|image_generation|generate_image|dall|text_to_image|draw)$/i, renderer: "image-gen" },
  { test: /^(visualizer|widget|render_widget|inline_view)$/i, renderer: "visualizer" },

  { test: /^(ninide__)?(team_create|create_team)$/i, renderer: "team-create" },
  { test: /^(ninide__)?(team_delete|delete_team)$/i, renderer: "team-delete" },
  { test: /^(ninide__)?(team_status|status)$/i, renderer: "team-status" },
  { test: /^(agent_mail|send_mail|email)$/i, renderer: "agent-mail" },
  { test: /^(specialist|expert_list)$/i, renderer: "specialist" },
];

export function detectToolRenderer(kind: string): ToolRenderer {
  const k = (kind || "").trim();
  if (!k) return "unknown";
  for (const { test, renderer } of RENDERER_MAP) {
    if (test.test(k)) return renderer;
  }
  return "default";
}

export function rendererLabel(renderer: ToolRenderer): string {
  switch (renderer) {
    case "command":
      return localize("toolRenderer.command", "Command");
    case "edit":
      return localize("toolRenderer.edit", "File Edit");
    case "read":
      return localize("toolRenderer.read", "File Read");
    case "search":
      return localize("toolRenderer.search", "Web Search");
    case "task":
      return localize("toolRenderer.task", "Subagent");
    case "defer-execute":
      return localize("toolRenderer.deferExecute", "Deferred Execution");
    case "send-message":
      return localize("toolRenderer.sendMessage", "Send Message");
    case "image-gen":
      return localize("toolRenderer.imageGen", "Image Generation");
    case "visualizer":
      return localize("toolRenderer.visualizer", "Visualizer");
    case "team-create":
      return localize("toolRenderer.teamCreate", "Create Team");
    case "team-delete":
      return localize("toolRenderer.teamDelete", "Disband Team");
    case "team-status":
      return localize("toolRenderer.teamStatus", "Team Status");
    case "agent-mail":
      return localize("toolRenderer.email", "Email");
    case "specialist":
      return localize("toolRenderer.specialist", "Specialist");
    case "default":
      return localize("toolRenderer.default", "Tool");
    default:
      return localize("toolRenderer.unknown", "Unknown Tool");
  }
}

export function summarizeTool(tc: ToolCallView, renderer: ToolRenderer): string {
  const raw = tc.rawInput as Record<string, unknown> | undefined;
  switch (renderer) {
    case "send-message": {
      const msg = raw?.message ?? raw?.text ?? raw?.content;
      return typeof msg === "string" ? msg.slice(0, 80) : tc.title;
    }
    case "image-gen": {
      const prompt = raw?.prompt ?? raw?.description;
      return typeof prompt === "string" ? localize("toolRenderer.summary.imageGen", "Generate image: {0}", prompt.slice(0, 60)) : tc.title;
    }
    case "task": {
       
      const type = raw?.subagent_type ?? raw?.subagentType ?? raw?.type;
      const desc = raw?.description ?? raw?.prompt;
      const typeStr = typeof type === "string" ? type : "";
      const descStr =
        typeof desc === "string" ? (desc.length > 50 ? desc.slice(0, 50) + "…" : desc) : tc.title;
      return typeStr ? localize("toolRenderer.summary.dispatchSubagent", "Dispatch {0}: {1}", typeStr, descStr) : descStr;
    }
    case "team-create": {
      const members = raw?.members;
      const n = Array.isArray(members) ? members.length : raw?.memberCount;
      return typeof n === "number" ? localize("toolRenderer.summary.teamCreate", "Create team ({0} members)", n) : tc.title;
    }
    case "defer-execute": {
      const cmds = raw?.commands ?? raw?.items;
      const n = Array.isArray(cmds) ? cmds.length : undefined;
      return typeof n === "number" ? localize("toolRenderer.summary.deferExecute", "Defer {0} commands", n) : tc.title;
    }
    case "edit": {
       
      if (tc.kind === "apply_patch") {
        const filePath = raw?.file_path;
        const hunks = raw?.hunks;
        const pathStr = typeof filePath === "string" ? basenameOf(filePath) : "";
        const hunksStr = typeof hunks === "number" ? ` (${hunks} ${hunks === 1 ? "hunk" : "hunks"})` : "";
        return pathStr ? localize("toolRenderer.summary.applyPatch", "Apply patch {0}{1}", pathStr, hunksStr) : tc.title;
      }
       
      const editPath = raw?.file_path ?? raw?.filePath ?? raw?.path;
      if (typeof editPath === "string" && editPath.length > 0) {
        return localize("toolRenderer.summary.editFile", "Edit {0}", basenameOf(editPath));
      }
      return tc.title;
    }
    case "command": {
       
      if (tc.kind === "apply_command") {
        const cmd = raw?.command;
        if (typeof cmd === "string") {
          return cmd.length > 80 ? cmd.slice(0, 80) + "…" : cmd;
        }
      }
      return tc.title;
    }
    default:
      return tc.title;
  }
}

function basenameOf(p: string): string {
  if (!p) return "";
  const norm = p.replace(/\\/g, "/");
  const idx = norm.lastIndexOf("/");
  return idx >= 0 ? norm.slice(idx + 1) : norm;
}
