/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useState } from "react";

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
      { id: "task:list", description: "列出当前会话的 TaskStep 清单。" },
      { id: "task:complete", description: "把一个 TaskStep 标记为 completed；幂等。" },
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
      { id: "notification:list", description: "读取最近的通知；用于外部 dashboard 镜像。" },
    ],
  },
  {
    packageId: "ninide-plan",
    label: "NinIDE Plan Mode (read-only)",
    capabilities: [
      { id: "plan:get", description: "读取当前会话的 plan 文本与状态；不可修改。" },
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
      { id: "calendar:list", description: "列出指定时间窗口内的本地日程条目。" },
      { id: "calendar:create", description: "创建日程条目；先创建 SideEffectIntent 等用户确认后再 commit。" },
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
      <section className="mcp-endpoint-card mcp-endpoint-card--off" aria-label="MCP endpoint 状态">
        <header>
          <h3>MCP endpoint</h3>
          <span className="mcp-endpoint-card__pill mcp-endpoint-card__pill--off">未启用</span>
        </header>
        <p>设置 <code>NINIDE_MCP_STDIO=1</code> 后启动 stdio MCP server；外部 Claude Desktop / 其他 NinIDE 才能调用本地能力。</p>
      </section>
    );
  }

  const runtime = overrideRuntimeTools
    ? overrideRuntimeTools.map((tool) => ({ id: tool.id, description: tool.description ?? "" }))
    : runtimeTools;
  const totalTools = totalBuiltIn + runtime.length;

  return (
    <section className="mcp-endpoint-card" aria-label="MCP endpoint 状态">
      <header>
        <div>
          <h3>MCP endpoint</h3>
          <p>通过 stdio 暴露给外部 MCP client。Discovery ≠ Authorization：每个 tool 仍受本地 runtime 的 effectivePolicy 拦截。</p>
        </div>
        <span className="mcp-endpoint-card__pill mcp-endpoint-card__pill--on">{totalTools} tools</span>
      </header>
      {error && <p className="mcp-endpoint-card__error">读取 tool 列表失败：{error}</p>}
      <details open={totalTools <= 12}>
        <summary>Per-package exporters（{totalBuiltIn}）</summary>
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
        <summary>Runtime collaboration capabilities（{runtime.length}）</summary>
        {runtime.length === 0 ? (
          <p className="mcp-endpoint-card__empty">尚未返回 runtime tool 列表。</p>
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
