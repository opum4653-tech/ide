/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { defaultAgentWorkspaceDir } from "../../../host/core/hostPaths";
import { resolveActiveCwd, resolveToolPath } from "../../fs/workspace/paths";
import { registerGuardedTool } from "../../common/toolSafety";

export interface DiagnosticsToolsConfig {
  cwd?: string;
}

export default function appDiagnosticsTools(config: DiagnosticsToolsConfig = {}): ExtensionFactory {
  const baseCwd = resolve(config.cwd ?? defaultAgentWorkspaceDir());

  return (ninsorAgent: ExtensionAPI) => {
    registerGuardedTool(ninsorAgent, {
      name: "workspace_diagnostics",
      label: "Workspace diagnostics",
      description:
        "Perform a comprehensive project environment check: detect project type (Node, Rust, Python), " +
        "read dependencies, active branch, toolchain configurations, and workspace health.",
      access: "readonly",
      executionMode: "parallel",
      parameters: {
        type: "object",
        properties: {
          subpath: { type: "string", description: "Optional subpath to check within workspace" },
        },
      },
      execute: async (_toolCallId, params, _signal, _onUpdate, ctx) => {
        const activeCwd = resolveActiveCwd(baseCwd, ctx);
        const targetDir =
          typeof params.subpath === "string" && params.subpath.trim()
            ? resolveToolPath(activeCwd, params.subpath)
            : activeCwd;

        const info: {
          directory: string;
          projectTypes: string[];
          nodeVersion: string;
          packageJson?: { name?: string; version?: string; dependencies?: string[]; devDependencies?: string[] };
          cargoToml?: boolean;
          tsConfig?: boolean;
        } = {
          directory: targetDir,
          projectTypes: [],
          nodeVersion: process.version,
        };

        const packageJsonPath = join(targetDir, "package.json");
        if (existsSync(packageJsonPath)) {
          info.projectTypes.push("Node / TypeScript");
          try {
            const raw = JSON.parse(readFileSync(packageJsonPath, "utf8")) as {
              name?: string;
              version?: string;
              dependencies?: Record<string, string>;
              devDependencies?: Record<string, string>;
            };
            info.packageJson = {
              name: raw.name,
              version: raw.version,
              dependencies: Object.keys(raw.dependencies ?? {}),
              devDependencies: Object.keys(raw.devDependencies ?? {}),
            };
          } catch {
            // Ignore parse failure
          }
        }

        const cargoTomlPath = join(targetDir, "Cargo.toml");
        if (existsSync(cargoTomlPath)) {
          info.projectTypes.push("Rust (Cargo)");
          info.cargoToml = true;
        }

        const tsConfigPath = join(targetDir, "tsconfig.json");
        if (existsSync(tsConfigPath)) {
          info.tsConfig = true;
        }

        const pyprojectPath = join(targetDir, "pyproject.toml");
        const requirementsPath = join(targetDir, "requirements.txt");
        if (existsSync(pyprojectPath) || existsSync(requirementsPath)) {
          info.projectTypes.push("Python");
        }

        if (info.projectTypes.length === 0) {
          info.projectTypes.push("Generic / Undefined");
        }

        const outputText = [
          `### Workspace Diagnostics:`,
          `- **Path:** \`${info.directory}\``,
          `- **Detected Ecosystems:** ${info.projectTypes.join(", ")}`,
          `- **Node Engine:** ${info.nodeVersion}`,
          info.packageJson
            ? `- **Package:** ${info.packageJson.name ?? "unnamed"}@${info.packageJson.version ?? "0.0.0"} (${info.packageJson.dependencies?.length ?? 0} deps, ${info.packageJson.devDependencies?.length ?? 0} devDeps)`
            : "",
          info.cargoToml ? `- **Rust Workspace:** Cargo.toml present` : "",
          info.tsConfig ? `- **TypeScript:** tsconfig.json present` : "",
        ]
          .filter(Boolean)
          .join("\n");

        return {
          content: [{ type: "text" as const, text: outputText }],
          details: { ok: true, info },
        };
      },
    });
  };
}
