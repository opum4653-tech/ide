/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ToolCallView } from "@/stores/sessionStore";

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
      return "终端命令";
    case "edit":
      return "文件编辑";
    case "read":
      return "文件读取";
    case "search":
      return "网络搜索";
    case "task":
      return "子代理";
    case "defer-execute":
      return "延迟执行";
    case "send-message":
      return "发送消息";
    case "image-gen":
      return "图像生成";
    case "visualizer":
      return "可视化";
    case "team-create":
      return "创建团队";
    case "team-delete":
      return "解散团队";
    case "team-status":
      return "团队状态";
    case "agent-mail":
      return "Email";
    case "specialist":
      return "专家";
    case "default":
      return "工具";
    default:
      return "未知工具";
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
      return typeof prompt === "string" ? `生成图像:${prompt.slice(0, 60)}` : tc.title;
    }
    case "task": {
       
      const type = raw?.subagent_type ?? raw?.subagentType ?? raw?.type;
      const desc = raw?.description ?? raw?.prompt;
      const typeStr = typeof type === "string" ? type : "";
      const descStr =
        typeof desc === "string" ? (desc.length > 50 ? desc.slice(0, 50) + "…" : desc) : tc.title;
      return typeStr ? `派发子代理 (${typeStr}): ${descStr}` : descStr;
    }
    case "team-create": {
      const members = raw?.members;
      const n = Array.isArray(members) ? members.length : raw?.memberCount;
      return typeof n === "number" ? `创建团队(${n} 名成员)` : tc.title;
    }
    case "defer-execute": {
      const cmds = raw?.commands ?? raw?.items;
      const n = Array.isArray(cmds) ? cmds.length : undefined;
      return typeof n === "number" ? `延迟执行 ${n} 条命令` : tc.title;
    }
    case "edit": {
       
      if (tc.kind === "apply_patch") {
        const filePath = raw?.file_path;
        const hunks = raw?.hunks;
        const pathStr = typeof filePath === "string" ? basenameOf(filePath) : "";
        const hunksStr = typeof hunks === "number" ? ` (${hunks} ${hunks === 1 ? "hunk" : "hunks"})` : "";
        return pathStr ? `应用补丁 ${pathStr}${hunksStr}` : tc.title;
      }
       
      const editPath = raw?.file_path ?? raw?.filePath ?? raw?.path;
      if (typeof editPath === "string" && editPath.length > 0) {
        return `编辑 ${basenameOf(editPath)}`;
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
