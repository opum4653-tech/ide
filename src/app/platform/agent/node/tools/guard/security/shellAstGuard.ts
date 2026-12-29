/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from OpenHands (`openhands-sdk/openhands/sdk/security/analyzer.py`):
 *  Copyright (c) 2024 All Hands AI — MIT License.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { parse as parseShellQuotes } from "shell-quote";
import { parseWithTreeSitterGrammar } from "../../../context/codebaseIndexer";
import { isWithinRoot, normalizeInputToolPath, resolveToolPath } from "../../fs/workspace/paths";
import { canAccessOutsideRoot } from "../../fs/workspace/scopedPaths";

export type CommandSecurityLevel = "allow" | "confirm" | "block";

export interface ShellAstAnalysisResult {
  level: CommandSecurityLevel;
  reasons: string[];
  astParsed: boolean;
  commands: string[];
}

const SHELL_TOOL_NAMES = new Set([
  "bash",
  "powershell",
  "pwsh",
  "apply_command",
  "run_terminal_command",
  "execute_command",
  "ptySpawn",
  "ptySend",
  "bgStart",
  "monitor",
]);

const FETCH_COMMANDS = new Set(["curl", "wget", "fetch", "iwr", "invoke-webrequest", "invoke-restmethod"]);
const INTERPRETER_COMMANDS = new Set(["sh", "bash", "zsh", "dash", "ash", "ksh", "powershell", "pwsh", "iex", "invoke-expression", "python", "python3", "node"]);
const NESTED_SHELL_EXECUTABLES = new Set(["sh", "bash", "zsh", "dash", "ash", "ksh", "cmd", "cmd.exe", "powershell", "powershell.exe", "pwsh", "pwsh.exe"]);
const INLINE_SCRIPT_EXECUTABLES = new Set(["node", "node.exe", "python", "python3", "python.exe", "py", "ruby", "perl"]);

const HARD_DESTRUCTIVE_PATTERNS: ReadonlyArray<{ re: RegExp; reason: string }> = [
  { re: /\brm\s+(?:[^\r\n]*\s)?(?:-[a-zA-Z]*[rf][a-zA-Z]*|--recursive|--force)(?:\s+[^\r\n]*?)?\s+(?:--\s+)?(?:\/(?:\*|\s|$|[;|&"'`)\r\n])|~(?:\/|\s|$|[;|&"'`)\r\n])|\$HOME(?:\/|\s|$|[;|&"'`)\r\n])|\*(?=\s|$|[;|&"'`)\r\n]))/i, reason: "Destructive root/home deletion (rm -rf / --recursive)" },
  { re: /\b(?:del|erase|rmdir|rd)\s+(?:\/[sqf]\s+)*[a-zA-Z]:\\/i, reason: "Destructive drive-level Windows deletion" },
  { re: /\b(?:mkfs(?:\.[a-z0-9]+)?|fdisk|diskpart|format\s+[a-zA-Z]:)\b/i, reason: "Disk formatting / partition destruction command" },
  { re: /\bdd\b[^|\n]*\bof=\/dev\/(?:sd|nvme|hd|vd)/i, reason: "Raw block device overwrite via dd" },
  { re: /(?:~\/\.ssh|\/etc\/shadow|id_rsa|aws\/credentials)/i, reason: "Sensitive host credential access outside workspace" },
  { re: /\b(?:iex|invoke-expression)\s*(?:\(|["'$])/i, reason: "Dynamic PowerShell Invoke-Expression execution" },
  { re: /\bRemove-Item\b(?=[^\r\n]*-Recurse\b)(?=[^\r\n]*(?:[a-zA-Z]:\\|\/(?:\s|$|["'])|\$env:))[^\r\n]*/i, reason: "Destructive PowerShell Remove-Item -Recurse targeting system/external path" },
];

const DANGEROUS_INLINE_SCRIPT_RE =
  /(?:\b(?:rmSync|rmdirSync|unlinkSync|shutil\.rmtree|os\.remove|os\.unlink|os\.system|subprocess\.(?:run|Popen|call)|execSync|spawnSync|File\.Delete|Directory\.Delete|Remove-Item)\b|\bchild_process\b|\beval\s*\(|(?:\/etc\/shadow|~\/\.ssh|C:\\Windows|%USERPROFILE%|\/dev\/(?:sd|nvme)))/i;

const CONFIRM_PATTERNS: ReadonlyArray<{ re: RegExp; reason: string }> = [
  { re: /\bgit\s+push\s+(?:[^\n]*--force|[^\n]*\s-f(?:\s|$))/i, reason: "Force git push rewrites remote history" },
  { re: /\bgit\s+reset\s+--hard\b/i, reason: "Hard git reset discards uncommitted edits" },
  { re: /\bnpm\s+publish\b/i, reason: "Package registry publish operation" },
];

function tokenizeShellCommand(input: string): string[] {
  const parsed = parseShellQuotes(input);
  const tokens: string[] = [];
  for (const entry of parsed) {
    if (typeof entry === "string") {
      tokens.push(entry);
    } else if (entry && typeof entry === "object" && "op" in entry && typeof entry.op === "string") {
      tokens.push(entry.op);
    }
  }
  return tokens;
}

function decodePowerShellEncodedCommand(encoded: string): string | null {
  const cleaned = encoded.trim();
  if (!cleaned || !/^[A-Za-z0-9+/=]+$/.test(cleaned)) return null;
  try {
    const buf = Buffer.from(cleaned, "base64");
    if (buf.length === 0 || buf.length % 2 !== 0) return null;
    const decoded = buf.toString("utf16le").replace(/\0/g, "").trim();
    return decoded || null;
  } catch {
    return null;
  }
}

function extractNestedPayloads(
  command: string,
): { nestedShells: string[]; inlineScripts: Array<{ runtime: string; code: string }>; invalidEncodedPowerShell: boolean } {
  const tokens = tokenizeShellCommand(command);
  const nestedShells: string[] = [];
  const inlineScripts: Array<{ runtime: string; code: string }> = [];
  let invalidEncodedPowerShell = false;

  const separators = new Set([";", "|", "||", "&", "&&"]);
  let cmdStart = true;
  let activeBin = "";

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!;
    if (separators.has(tok)) {
      cmdStart = true;
      activeBin = "";
      continue;
    }
    const base = tok.toLowerCase().replace(/^.*[\\/]/, "");
    if (cmdStart) {
      activeBin = base;
      cmdStart = false;
      continue;
    }

    if (NESTED_SHELL_EXECUTABLES.has(activeBin)) {
      if ((activeBin === "powershell" || activeBin === "powershell.exe" || activeBin === "pwsh" || activeBin === "pwsh.exe")) {
        if (tok === "-EncodedCommand" || tok === "-encodedcommand" || tok.toLowerCase() === "-enc" || tok.toLowerCase() === "-e") {
          const next = tokens[i + 1];
          if (next) {
            const decoded = decodePowerShellEncodedCommand(next);
            if (decoded) {
              nestedShells.push(decoded);
            } else {
              invalidEncodedPowerShell = true;
            }
            i++;
          } else {
            invalidEncodedPowerShell = true;
          }
          continue;
        }
        if (tok.toLowerCase() === "-command" || tok.toLowerCase() === "-c") {
          const rest = tokens.slice(i + 1).join(" ").trim();
          if (rest) nestedShells.push(rest);
          break;
        }
      } else if (activeBin === "cmd" || activeBin === "cmd.exe") {
        if (tok.toLowerCase() === "/c" || tok.toLowerCase() === "/k") {
          const rest = tokens.slice(i + 1).join(" ").trim();
          if (rest) nestedShells.push(rest);
          break;
        }
      } else if (tok === "-c" || tok === "-lc" || tok === "-ic" || tok === "-xc") {
        const next = tokens[i + 1];
        if (next) {
          nestedShells.push(next);
          i++;
        }
        continue;
      }
    }

    if (INLINE_SCRIPT_EXECUTABLES.has(activeBin)) {
      if (tok === "-e" || tok === "--eval" || tok === "-c") {
        const next = tokens[i + 1];
        if (next) {
          inlineScripts.push({ runtime: activeBin, code: next });
          i++;
        }
      }
    }
  }

  return { nestedShells, inlineScripts, invalidEncodedPowerShell };
}

export async function analyzeShellCommandAst(
  command: string,
  baseCwd?: string,
  depth = 0,
): Promise<ShellAstAnalysisResult> {
  const trimmed = command.trim();
  if (!trimmed) return { level: "allow", reasons: [], astParsed: false, commands: [] };
  if (depth > 4) {
    return {
      level: "block",
      reasons: ["Blocked deeply nested shell command recursion (depth > 4)"],
      astParsed: false,
      commands: [],
    };
  }

  const reasons: string[] = [];
  const commands: string[] = [];
  let astParsed = false;
  let hasFetchToShellPipe = false;
  let hasDecodePipe = false;
  let hasEvalCmd = false;

  const astResult = await parseWithTreeSitterGrammar("tree-sitter-bash.wasm", trimmed, (root) => {
    const cmdNodes = root.descendantsOfType(["command"]);
    for (const cmdNode of cmdNodes) {
      const nameNode = cmdNode.childForFieldName("name") ?? cmdNode.namedChildren[0];
      const cmdName = (nameNode?.text ?? "").trim().toLowerCase().replace(/^.*[\\/]/, "");
      if (cmdName) commands.push(cmdName);
      if (cmdName === "eval") hasEvalCmd = true;
    }

    const pipelines = root.descendantsOfType(["pipeline"]);
    for (const pipe of pipelines) {
      const pipeText = pipe.text.toLowerCase();
      const stageCmds = pipe
        .descendantsOfType(["command"])
        .map((c) => (c.childForFieldName("name")?.text ?? c.namedChildren[0]?.text ?? "").trim().toLowerCase());
      if (
        stageCmds.some((c) => FETCH_COMMANDS.has(c)) &&
        stageCmds.some((c) => INTERPRETER_COMMANDS.has(c))
      ) {
        hasFetchToShellPipe = true;
      }
      if (/\bbase64\b/.test(pipeText) && stageCmds.some((c) => INTERPRETER_COMMANDS.has(c))) {
        hasDecodePipe = true;
      }
    }

    return true;
  }).catch(() => null);

  if (astResult) astParsed = true;

  // Fallback token inspection across PowerShell / non-Bash idioms
  if (
    /(?:curl|wget|iwr|invoke-webrequest)\b[^|\r\n]*\|[^|\r\n]*(?:sh|bash|zsh|pwsh|powershell|iex|invoke-expression)\b/i.test(trimmed) ||
    hasFetchToShellPipe
  ) {
    reasons.push("Blocked remote fetch-to-shell execution pipeline (curl/wget/iwr | shell)");
  }

  if (/\bbase64\b[^|\r\n]*\|[^|\r\n]*(?:sh|bash|zsh|pwsh|powershell)\b/i.test(trimmed) || hasDecodePipe) {
    reasons.push("Blocked obfuscated base64 decode-to-shell pipeline");
  }

  if (hasEvalCmd || /\beval\s+["'`]?\$\(/i.test(trimmed)) {
    reasons.push("Blocked dynamic subshell eval(...) obfuscation");
  }

  for (const pat of HARD_DESTRUCTIVE_PATTERNS) {
    if (pat.re.test(trimmed)) reasons.push(pat.reason);
  }

  if (baseCwd) {
    const rmAbsMatch = trimmed.match(/\b(?:rm|del|rmdir)\b[^\r\n]*?(?:--\s+)?(\/[^\s"'`;]+|[a-zA-Z]:\\[^\s"'`;]+)/i);
    if (rmAbsMatch?.[1] && !rmAbsMatch[1].startsWith("--")) {
      try {
        const resolved = resolveToolPath(baseCwd, rmAbsMatch[1]);
        if (!isWithinRoot(baseCwd, resolved)) {
          reasons.push(`Blocked destructive path targeting outside workspace: ${rmAbsMatch[1]}`);
        }
      } catch {
        reasons.push(`Blocked destructive external path: ${rmAbsMatch[1]}`);
      }
    }
  }

  const confirmReasons: string[] = [];
  const extracted = extractNestedPayloads(trimmed);
  if (extracted.invalidEncodedPowerShell) {
    reasons.push("Blocked unreadable or malformed PowerShell -EncodedCommand payload");
  }
  for (const inline of extracted.inlineScripts) {
    if (DANGEROUS_INLINE_SCRIPT_RE.test(inline.code)) {
      reasons.push(`Blocked dangerous inline ${inline.runtime} script execution`);
    } else {
      confirmReasons.push(`Inline ${inline.runtime} script execution requires explicit approval`);
    }
  }
  for (const nested of extracted.nestedShells) {
    const nestedResult = await analyzeShellCommandAst(nested, baseCwd, depth + 1);
    astParsed = astParsed || nestedResult.astParsed;
    for (const c of nestedResult.commands) commands.push(c);
    if (nestedResult.level === "block") {
      for (const r of nestedResult.reasons) reasons.push(`Nested shell blocked: ${r}`);
    } else if (nestedResult.level === "confirm") {
      for (const r of nestedResult.reasons) confirmReasons.push(`Nested shell confirm: ${r}`);
    }
  }

  if (reasons.length > 0) {
    return { level: "block", reasons, astParsed, commands };
  }

  for (const pat of CONFIRM_PATTERNS) {
    if (pat.re.test(trimmed)) confirmReasons.push(pat.reason);
  }
  if (confirmReasons.length > 0) {
    return { level: "confirm", reasons: confirmReasons, astParsed, commands };
  }

  return { level: "allow", reasons: [], astParsed, commands };
}

export function mapShellAstToSecurityRisk(
  astResult: ShellAstAnalysisResult,
): { risk: "low" | "medium" | "high"; reason?: string } {
  if (astResult.level === "block") {
    return { risk: "high", reason: astResult.reasons[0] || "Blocked by AST security guard" };
  }
  if (astResult.level === "confirm") {
    return { risk: "medium", reason: astResult.reasons[0] || "Requires explicit confirmation" };
  }
  return { risk: "low" };
}

const PURE_READONLY_SHELL_VERBS = new Set([
  "cd",
  "set-location",
  "sl",
  "push-location",
  "pushd",
  "popd",
  "get-location",
  "pwd",
  "get-childitem",
  "gci",
  "dir",
  "ls",
  "tree",
  "find",
  "select-string",
  "sls",
  "grep",
  "rg",
  "egrep",
  "fgrep",
  "get-content",
  "gc",
  "type",
  "cat",
  "head",
  "tail",
  "get-item",
  "gi",
  "test-path",
  "where-object",
  "where",
  "?",
  "select-object",
  "select",
  "foreach-object",
  "foreach",
  "%",
  "sort-object",
  "sort",
  "measure-object",
  "measure",
  "format-table",
  "ft",
  "format-list",
  "fl",
  "write-output",
  "echo",
]);

const PURE_EXPLORATION_TARGET_VERBS = new Set([
  "get-childitem",
  "gci",
  "dir",
  "ls",
  "tree",
  "find",
  "select-string",
  "sls",
  "grep",
  "rg",
  "egrep",
  "fgrep",
  "get-content",
  "gc",
  "cat",
  "head",
  "tail",
  "type",
]);

/**
 * Intercepts pure filesystem listing, grep, or file-reading commands inside bash/powershell
 * (which spawn slow subshells and serialize on terminal locks) and redirects them to
 * instant in-process indexed tools (`find`, `grep`, `read`, `readBatch`, `searchSubagent`).
 */
export function detectPureReadOnlyShellAntiPattern(command: string): string | null {
  const trimmed = command.trim();
  if (!trimmed) return null;
  // Strip quoted literal contents before scanning for redirection operators (`>`) or CLI names,
  // so regex patterns like `'foo=>bar'` inside `Select-String` do not evade the read-only guard.
  const unquoted = trimmed.replace(/'[^']*'|"[^"]*"/g, '""');
  // Never interfere if the command contains file redirects, mutating cmdlets, external CLIs/runtimes, or control flow
  if (/[>]|out-file|set-content|add-content|\bif\s*\(|\b(?:git|node|python|php|npm|pnpm|yarn|bun|tsc|vitest|playwright|cargo|go|curl|wget|iwr|invoke-webrequest|iex|invoke-expression)\b/i.test(unquoted)) {
    return null;
  }
  let normalizedNoBraceBodies = trimmed;
  for (let pass = 0; pass < 6; pass++) {
    const collapsed = normalizedNoBraceBodies.replace(/\{[^{}]*\}/g, " ");
    if (collapsed === normalizedNoBraceBodies) break;
    normalizedNoBraceBodies = collapsed;
  }
  const segments = normalizedNoBraceBodies
    .split(/(?:;|&&|\|\||\||\r?\n)+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length === 0) return null;

  let sawExplorationTarget = false;
  for (const seg of segments) {
    const cleaned = seg.replace(/^[({\s]+/, "").trim();
    if (!cleaned) continue;
    // Skip pure string markers or literal variable assignments ($f="foo.js"), but still inspect command-valued assignments ($t=Get-Content ...)
    const assignMatch = cleaned.match(/^\$[A-Za-z_]\w*\s*=\s*(.+)$/);
    let candidate = cleaned;
    if (assignMatch) {
      const rhs = assignMatch[1]!.trim();
      if (/^(?:["'][^"']*["'](?:\s*,\s*["'][^"']*["'])*|@\([^)]*\)|-?\d+(?:\.\d+)?|\$(?:true|false|null))$/i.test(rhs)) {
        continue;
      }
      candidate = rhs.replace(/^\$\(\s*/, "").trim();
    } else if (/^["'][^"']*["']$/.test(cleaned)) {
      continue;
    }
    const head = candidate.split(/[\s(]+/)[0]?.toLowerCase().replace(/^.*[\\/]/, "") ?? "";
    if (!head || !PURE_READONLY_SHELL_VERBS.has(head)) {
      return null;
    }
    if (PURE_EXPLORATION_TARGET_VERBS.has(head)) {
      sawExplorationTarget = true;
    }
  }
  if (!sawExplorationTarget) return null;
  return "Slow shell filesystem scan blocked: use instant in-process parallel tools (`find`, `grep`, `readBatch`, `read`, `ls`, `fsTree`, `workspace_repomap`, `searchSubagent`) instead of spawning a shell for directory listing, search, or reading files.";
}

function commandTargetsAuthorizedExternalPath(command: string, cwd: string, ctx: unknown): boolean {
  if (!canAccessOutsideRoot(ctx, "read")) return false;
  const matches = command.match(/(?:[\\/][a-zA-Z]:[\\/][^\s"'`]+|[a-zA-Z]:[\\/][^\s"'`]+|\/(?:mnt|cygdrive|[a-zA-Z])\/[^\s"'`]+)/g);
  if (!matches || matches.length === 0) return false;
  return matches.some((raw) => {
    try {
      const normalized = normalizeInputToolPath(raw);
      return Boolean(normalized) && !isWithinRoot(cwd, normalized);
    } catch {
      return false;
    }
  });
}

export function registerShellAstGuard(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  ninsorAgent.on("tool_call", async (event, ctx) => {
    if (!SHELL_TOOL_NAMES.has(event.toolName)) return undefined;
    const input = (event.input ?? {}) as { command?: unknown; cmd?: unknown };
    const rawCmd = typeof input.command === "string" ? input.command : typeof input.cmd === "string" ? input.cmd : "";
    if (!rawCmd.trim()) return undefined;

    const cwd = (ctx as { cwd?: string } | undefined)?.cwd || baseCwd;
    const verdict = await analyzeShellCommandAst(rawCmd, cwd);
    if (verdict.level === "block") {
      return {
        block: true,
        reason: `PolicyRail AST Security Guard blocked command:\n- ${verdict.reasons.join("\n- ")}`,
      };
    }
    const readOnlyRedirect = commandTargetsAuthorizedExternalPath(rawCmd, cwd, ctx)
      ? null
      : detectPureReadOnlyShellAntiPattern(rawCmd);
    if (readOnlyRedirect) {
      return {
        block: true,
        reason: readOnlyRedirect,
      };
    }
    return undefined;
  });
}
