/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type RiskLevel = "low" | "medium" | "high";

export interface CommandRiskResult {
   
  level: RiskLevel;
   
  reasons: string[];
}

function isDangerousRmPath(path: string): boolean {
  if (!path) return false;
  if (path === "/" || path === "~") return true;
  if (path === "$HOME" || path === "${HOME}") return true;
  if (path.includes("*")) return true;
  if (path === ".git" || /(^|\/)\.git(\/|$)/.test(path)) return true;
  if (/^\/(usr|var|etc|bin|sbin|lib|opt|boot|root|home|System|Library|tmp|dev)\/?$/.test(path))
    return true;
  return false;
}

interface ParsedRm {
  recursive: boolean;
  force: boolean;
  paths: string[];
}

function parseRmCommand(command: string): ParsedRm | null {
  const tokens = command.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;
  let i = 0;
  if (tokens[i] === "sudo") i++;
  const head = tokens[i];
  if (!head) return null;
  if (!/^(\\?rm|.*\/rm)$/.test(head)) return null;
  i++;
  let recursive = false;
  let force = false;
  const paths: string[] = [];
  let dashDashSeen = false;
  for (; i < tokens.length; i++) {
    const tok = tokens[i];
    if (dashDashSeen) {
      paths.push(tok);
      continue;
    }
    if (tok === "--") {
      dashDashSeen = true;
      continue;
    }
    if (tok === "--recursive") {
      recursive = true;
      continue;
    }
    if (tok === "--force") {
      force = true;
      continue;
    }
    if (/^--/.test(tok)) continue;
    if (/^-[a-zA-Z]+$/.test(tok)) {
      for (const ch of tok.slice(1)) {
        if (ch === "r" || ch === "R") recursive = true;
        else if (ch === "f") force = true;
      }
      continue;
    }
    paths.push(tok);
  }
  return { recursive, force, paths };
}

function checkRmRisk(parsed: ParsedRm): CommandRiskResult {
  if (parsed.recursive && parsed.force) {
    const dangerous = parsed.paths.filter(isDangerousRmPath);
    if (dangerous.length > 0) {
      return {
        level: "high",
        reasons: [`Force-recursive deletion of a dangerous path: ${dangerous.join(", ")}`],
      };
    }
    return { level: "medium", reasons: ["Force-recursive deletion (rm -rf)"] };
  }
  return { level: "low", reasons: [] };
}

const HIGH_RISK_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /dd\s+.*of=\/dev\//, reason: "dd writes to a block device" },
  { re: /mkfs/, reason: "Formats a filesystem (mkfs)" },
  { re: /chmod\s+777\s+\//, reason: "Grants 777 permissions on a root path" },
  { re: /git\s+reset\s+--hard/, reason: "git reset --hard discards working-tree changes" },
  { re: /git\s+clean\s+.*-[fFdDxX]+/, reason: "git clean forcibly removes untracked files" },
  { re: /git\s+push\s+.*--force/, reason: "git push --force overwrites the remote branch" },
  { re: /git\s+checkout\s+(-f|--force)/, reason: "git checkout --force discards local changes" },
  { re: /git\s+checkout\s+--\s+\./, reason: "git checkout -- . restores all files" },
  { re: /find\s+.*-exec\s/, reason: "find -exec runs an arbitrary command" },
  { re: /find\s+.*-delete/, reason: "find -delete removes files in bulk" },
];

const MEDIUM_RISK_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /git\s+branch\s+-D/, reason: "git branch -D forcibly deletes a branch" },
  { re: /git\s+stash\s+(drop|clear)/, reason: "git stash drop/clear discards stashed changes" },
  { re: /kill[\s]/, reason: "kill terminates a process" },
  { re: /killall[\s]/, reason: "killall terminates multiple processes" },
];

export function checkCommandRisk(command: string | undefined | null): CommandRiskResult {
  if (!command || !command.trim()) return { level: "low", reasons: [] };
  const cmd = command.trim();
  const rm = parseRmCommand(cmd);
  if (rm) return checkRmRisk(rm);
  for (const { re, reason } of HIGH_RISK_PATTERNS) {
    if (re.test(cmd)) return { level: "high", reasons: [reason] };
  }
  for (const { re, reason } of MEDIUM_RISK_PATTERNS) {
    if (re.test(cmd)) return { level: "medium", reasons: [reason] };
  }
  return { level: "low", reasons: [] };
}

export function riskLabel(level: RiskLevel): string {
  switch (level) {
    case "high":
      return "High risk";
    case "medium":
      return "Medium risk";
    default:
      return "";
  }
}
