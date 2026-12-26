/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  agentHome,
  aiTrackingDir,
  commandsDir,
  dataRoot,
  plansDir,
  pluginsDir,
  projectsDir,
  rulesDir,
  sandboxDir,
  skillsDir,
  userAgentsHome,
  vaultDir,
} from "./paths";
import { syncDefaultSkillsSync } from "./defaultSkills";
import { getAiTrackingStore } from "./sqlite/aiTrackingStore";

const LAYOUT_MARKER_FILE = ".layout-version";
const CURRENT_LAYOUT_VERSION = "3\n";
const SANDBOX_TMP_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const DEFAULT_GITIGNORE = `# >>> APP MANAGED SECURITY BLOCK >>>
# Default-deny: ignore all credentials, tokens, SQLite DBs, and temp state
*

# Un-ignore projects so allowlisted subdirs are inspectable
!projects/
projects/*
!projects/*/
projects/*/*

# Allowlisted project artifacts
!projects/*/agent-notes/
!projects/*/agent-notes/**
!projects/*/agent-tools/
!projects/*/agent-tools/**
!projects/*/agent-transcripts/
!projects/*/agent-transcripts/**
!projects/*/attachments/
!projects/*/attachments/**
!projects/*/canvases/
!projects/*/canvases/**
!projects/*/checkpoints/
!projects/*/checkpoints/**
!projects/*/mcps/
!projects/*/mcps/**
!projects/*/terminals/
!projects/*/terminals/**

# Allowlisted user/IDE customization directories
!agents/
!agents/**
!commands/
!commands/**
!plans/
!plans/**
!plugins/
!plugins/**
!rules/
!rules/**
!skills/
!skills/**
!subagents/
!subagents/**
# <<< APP MANAGED SECURITY BLOCK <<<
`;

const DEFAULT_ARGV_JSON = `{
\t// Runtime launch configuration (requires restart after edit)
\t"enable-crash-reporter": true
}
`;

function safeMkdir(dir: string, mode?: number): void {
  try {
    mkdirSync(dir, { recursive: true, ...(mode ? { mode } : {}) });
    if (mode !== undefined) {
      chmodSync(dir, mode);
    }
  } catch {
    // ignore permission/readonly fs errors
  }
}

function safeMoveFile(from: string, to: string, mode?: number): void {
  try {
    if (!existsSync(from) || existsSync(to)) return;
    try {
      renameSync(from, to);
    } catch {
      copyFileSync(from, to);
      unlinkSync(from);
    }
    if (mode !== undefined) {
      chmodSync(to, mode);
    }
  } catch {
    // non-fatal migration skip
  }
}

function pruneStaleSandboxTmp(tmpDir: string, nowMs = Date.now()): void {
  try {
    if (!existsSync(tmpDir)) return;
    for (const entry of readdirSync(tmpDir)) {
      const full = join(tmpDir, entry);
      try {
        const st = statSync(full);
        if (st.isFile() && nowMs - st.mtimeMs > SANDBOX_TMP_MAX_AGE_MS) {
          unlinkSync(full);
        }
      } catch {
        // ignore individual entry errors
      }
    }
  } catch {
    // ignore
  }
}

export function ensureDataLayoutSync(): void {
  const root = dataRoot();
  const agent = agentHome();

  for (const dir of [
    root,
    agent,
    userAgentsHome(),
    aiTrackingDir(),
    commandsDir(),
    plansDir(),
    pluginsDir(),
    projectsDir(),
    rulesDir(),
    sandboxDir("runtime"),
    sandboxDir("tmp"),
    skillsDir(),
  ]) {
    safeMkdir(dir);
  }
  safeMkdir(vaultDir(), 0o700);

  // Remove unused empty directories from earlier iterations so zero fake folders exist
  for (const unusedName of ["extensions", "subagents"]) {
    const unusedPath = join(root, unusedName);
    try {
      if (existsSync(unusedPath) && readdirSync(unusedPath).length === 0) {
        rmSync(unusedPath, { recursive: true, force: true });
      }
    } catch {
      // ignore
    }
  }

  const gitignorePath = join(root, ".gitignore");
  if (!existsSync(gitignorePath)) {
    try {
      writeFileSync(gitignorePath, DEFAULT_GITIGNORE, "utf8");
    } catch {
      // ignore
    }
  }

  const argvPath = join(root, "argv.json");
  if (!existsSync(argvPath)) {
    try {
      writeFileSync(argvPath, DEFAULT_ARGV_JSON, "utf8");
    } catch {
      // ignore
    }
  }

  const markerPath = join(root, LAYOUT_MARKER_FILE);
  const currentVersion = existsSync(markerPath)
    ? (() => {
        try {
          return readFileSync(markerPath, "utf8").trim();
        } catch {
          return "";
        }
      })()
    : "";

  if (currentVersion !== "3") {
    const legacyAgentDir = join(root, "agent");
    safeMoveFile(join(root, "editToolStats.json"), join(aiTrackingDir(), "editToolStats.json"));
    for (const sourceDir of [legacyAgentDir, agent]) {
      safeMoveFile(join(sourceDir, "app-harness-token"), join(vaultDir(), "app-harness-token"), 0o600);
      safeMoveFile(join(sourceDir, "app-harness-resume-token"), join(vaultDir(), "app-harness-resume-token"), 0o600);
    }
    // Keep auth.json in runtime/ (agentHome) so @earendil-works/pi-coding-agent AuthStorage finds it directly
    safeMoveFile(join(vaultDir(), "auth.json"), join(agent, "auth.json"), 0o600);

    // Migrate legacy ~/.ninsor/agent/* into ~/.ninsor/runtime/* so there is no agent vs agents duplicate
    if (existsSync(legacyAgentDir) && legacyAgentDir !== agent) {
      try {
        for (const entry of readdirSync(legacyAgentDir)) {
          const from = join(legacyAgentDir, entry);
          if (entry === "sandboxRuntime") {
            safeMoveFile(from, sandboxDir("runtime"));
          } else if (entry === "sandboxTmp") {
            safeMoveFile(from, sandboxDir("tmp"));
          } else {
            safeMoveFile(from, join(agent, entry));
          }
        }
        if (readdirSync(legacyAgentDir).length === 0) {
          rmSync(legacyAgentDir, { recursive: true, force: true });
        }
      } catch {
        // non-fatal if files are locked
      }
    }

    try {
      writeFileSync(markerPath, CURRENT_LAYOUT_VERSION, "utf8");
    } catch {
      // ignore
    }
  }

  try {
    getAiTrackingStore();
  } catch {
    // non-fatal if sqlite unavailable in restricted env
  }
  syncDefaultSkillsSync(skillsDir());
  pruneStaleSandboxTmp(sandboxDir("tmp"));
}
