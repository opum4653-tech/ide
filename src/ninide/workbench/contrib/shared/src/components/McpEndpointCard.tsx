/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useState } from "react";
import { localize } from "@ninide/nls";

interface McpExporterTool {
  id: string;
  description: string;
}

interface McpExporterPackage {
  packageId: string;
  label: string;
  capabilities: McpExporterTool[];
}

const RENDERER_BUILTIN_EXPORTERS: readonly McpExporterPackage[] = [
  {
    packageId: "ninide-task",
    label: "NinIDE Task Steps",
    capabilities: [
      { id: "task:list", description: "List TaskSteps in the active session." },
      { id: "task:complete", description: "Mark a TaskStep as completed (idempotent)." },
    ],
  },
  {
    packageId: "ninide-memory",
    label: "NinIDE Memory (read-only)",
    capabilities: [
    ],
  },
  {
    packageId: "ninide-notification",
    label: "NinIDE Notifications (read-only)",
    capabilities: [
      { id: "notification:list", description: "Read recent notifications for external dashboard mirroring." },
    ],
  },
  {
    packageId: "ninide-plan",
    label: "NinIDE Plan Mode (read-only)",
    capabilities: [
      { id: "plan:get", description: "Read current session plan text and state (read-only)." },
    ],
  },
  {
    packageId: "ninide-automation",

    label: "NinIDE Automation (passthrough → pi-background-tasks + pi-goal)",
    capabilities: [],
  },
  {
    packageId: "ninide-calendar",
    label: "NinIDE Calendar (read + write-after-approval)",
    capabilities: [
      { id: "calendar:list", description: "List local calendar entries within the requested time window." },
      { id: "calendar:create", description: "Create a calendar entry via a SideEffectIntent pending user approval." },
    ],
  },
];

interface McpEndpointCardProps {
   
  available: boolean;
   
  overrideExporters?: readonly McpExporterPackage[];
   
  overrideRuntimeTools?: ReadonlyArray<{ id: string; description?: string }>;
}

interface RuntimeTool {
  id: string;
  description: string;
}

export function McpEndpointCard({ available, overrideExporters, overrideRuntimeTools }: McpEndpointCardProps) {
  const exporters = useMemo<readonly McpExporterPackage[]>(() => overrideExporters ?? RENDERER_BUILTIN_EXPORTERS, [overrideExporters]);
  const builtInTools = useMemo(() => exporters.flatMap((exp) => exp.capabilities), [exporters]);
  const totalBuiltIn = builtInTools.length;

  const [runtimeTools, setRuntimeTools] = useState<RuntimeTool[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!available || overrideRuntimeTools) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/mcp/capabilities");
        if (!response.ok) throw new Error("HTTP " + String(response.status));
        const body = (await response.json()) as { capabilities: Array<{ id: string; description?: string }> };
        if (cancelled) return;
        setRuntimeTools(body.capabilities.map((cap) => ({ id: cap.id, description: cap.description ?? "" })));
      } catch (cause) {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    })();
    return () => { cancelled = true; };
  }, [available, overrideRuntimeTools]);

  if (!available) {
    return (
      <section className="mcp-endpoint-card mcp-endpoint-card--off" aria-label={localize("shared.mcpEndpoint.statusAria", "MCP endpoint status")}>
        <header>
          <h3>MCP endpoint</h3>
          <span className="mcp-endpoint-card__pill mcp-endpoint-card__pill--off">{localize("shared.mcpEndpoint.notEnabled", "Disabled")}</span>
        </header>
        <p>
          {localize("shared.mcpEndpoint.enableHintPrefix", "Set")} <code>NINIDE_MCP_STDIO=1</code>{" "}
          {localize("shared.mcpEndpoint.enableHintSuffix", "to start the stdio MCP server so external MCP clients can access local capabilities.")}
        </p>
      </section>
    );
  }

  const runtime = overrideRuntimeTools
    ? overrideRuntimeTools.map((tool) => ({ id: tool.id, description: tool.description ?? "" }))
    : runtimeTools;
  const totalTools = totalBuiltIn + runtime.length;

  return (
    <section className="mcp-endpoint-card" aria-label={localize("shared.mcpEndpoint.statusAria", "MCP endpoint status")}>
      <header>
        <div>
          <h3>MCP endpoint</h3>
          <p>{localize("shared.mcpEndpoint.description", "Exposed to external MCP clients over stdio. Discovery != Authorization: every tool remains enforced by the local runtime effectivePolicy.")}</p>
        </div>
        <span className="mcp-endpoint-card__pill mcp-endpoint-card__pill--on">{totalTools} tools</span>
      </header>
      {error && <p className="mcp-endpoint-card__error">{localize("shared.mcpEndpoint.readError", "Failed to read tool list: {0}", error)}</p>}
      <details open={totalTools <= 12}>
        <summary>{localize("shared.mcpEndpoint.exportersSummary", "Per-package exporters ({0})", totalBuiltIn)}</summary>
        <ul className="mcp-endpoint-card__list">
          {exporters.map((exp) => (
            <li key={exp.packageId}>
              <strong>{exp.packageId}</strong>
              <span className="mcp-endpoint-card__label">{exp.label}</span>
              <ul>
                {exp.capabilities.map((cap) => (
                  <li key={cap.id}>
                    <code>{cap.id}</code>
                    <span>{cap.description}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </details>
      <details>
        <summary>{localize("shared.mcpEndpoint.runtimeCapabilitiesSummary", "Runtime collaboration capabilities ({0})", runtime.length)}</summary>
        {runtime.length === 0 ? (
          <p className="mcp-endpoint-card__empty">{localize("shared.mcpEndpoint.noRuntimeTools", "No runtime tools returned yet.")}</p>
        ) : (
          <ul className="mcp-endpoint-card__list">
            {runtime.map((tool) => (
              <li key={tool.id}>
                <code>{tool.id}</code>
                <span>{tool.description}</span>
              </li>
            ))}
          </ul>
        )}
      </details>
    </section>
  );
}
