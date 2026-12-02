/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  findPiPackageCatalogEntry,
  type MarketplacePluginEntry,
  type MarketplaceScanResult,
  type PiPackageCatalogEntry,
} from "@ninide/shared-types";

export type PreflightLevel = "info" | "warning" | "danger";

export interface PreflightItem {
   
  id: string;
  level: PreflightLevel;
   
  label: string;
   
  detail: string;
}

export type PreflightAction = "install" | "upgrade" | "reinstall";

export interface InstallPreflight {
  pluginName: string;
   
  version: string | null;
   
  installedVersion: string | null;
  action: PreflightAction;
  sourceName: string;
  sourceKind: "local" | "remote" | "unknown";
  sourceLocation: string;
   
  facts: PreflightItem[];
   
  risks: PreflightItem[];
   
  blockers: PreflightItem[];
   
  takeover: { capability: string; capabilityLabel: string; owner: string } | null;
   
  requiresConfirmation: boolean;
}

function sourceKindOf(source: MarketplaceScanResult): "local" | "remote" | "unknown" {
  if (source.sourceKindValue === "local" || source.sourceKindValue === "remote") {
    return source.sourceKindValue;
  }
   
  const url = source.sourceUrlOrPath ?? "";
  if (/^(https?|git|ssh):\/\//i.test(url) || /^git@/.test(url)) return "remote";
  return url ? "local" : "unknown";
}

export function resolvePreflightAction(plugin: MarketplacePluginEntry): PreflightAction {
  const installed = plugin.installStatus === "installed";
  if (!installed) return "install";
  if (plugin.installedVersion && plugin.version && plugin.installedVersion !== plugin.version) return "upgrade";
  return "reinstall";
}

export function buildInstallPreflight(
  source: MarketplaceScanResult,
  plugin: MarketplacePluginEntry,
  options?: { catalogEntry?: PiPackageCatalogEntry | null },
): InstallPreflight {
  const sourceKind = sourceKindOf(source);
  const action = resolvePreflightAction(plugin);
  const facts: PreflightItem[] = [];
  const risks: PreflightItem[] = [];
  const blockers: PreflightItem[] = [];

  if (!source.sourceUrlOrPath) {
    blockers.push({
      id: "missing-source",
      level: "danger",
      label: "市场源没有地址",
      detail: "该条目所在的源缺少 sourceUrlOrPath,安装请求会被主进程拒绝。请先修复这个源的配置。",
    });
  }
  if (!plugin.relativePath) {
    blockers.push({
      id: "missing-relative-path",
      level: "danger",
      label: "条目缺少包路径",
      detail: "没有 relativePath 就无法定位要安装的包(目录源里它是一个子目录,远程源里它是一个包路径)。",
    });
  }

  facts.push({
    id: "source",
    level: "info",
    label: `来源:${source.sourceName}${source.builtIn ? "(内置)" : ""}`,
    detail:
      sourceKind === "remote"
        ? `远程目录 ${source.sourceUrlOrPath}`
        : `本机目录 ${source.sourceUrlOrPath}`,
  });
  if (plugin.version) {
    facts.push({
      id: "version",
      level: "info",
      label: `目标版本 v${plugin.version}`,
      detail: plugin.installedVersion
        ? `当前已安装 v${plugin.installedVersion}`
        : "这是一个还没装过的包",
    });
  }

  const payload: string[] = [];
  if (plugin.skillCount > 0) payload.push(`${plugin.skillCount} 个技能`);
  if (plugin.hasAgents) payload.push("助理定义");
  if (plugin.hasMcp) payload.push("MCP 服务器");
  if (plugin.hasHooks) payload.push("hooks");
  facts.push({
    id: "payload",
    level: "info",
    label: payload.length > 0 ? `包含:${payload.join(" / ")}` : "未声明额外内容",
    detail: "内容来自市场索引;安装会把这些文件放到 pi 的 plugins 目录下。",
  });

  if (plugin.hasHooks) {
    risks.push({
      id: "hooks-exec",
      level: "danger",
      label: "含 hooks:安装后会执行其中的脚本",
      detail:
        "hooks 由 pi 以你的身份运行,NinIDE 不会把它放进沙箱。请只安装你信任来源的包;装完可以在「插件·市场 → 已安装」里随时卸载。",
    });
  }
  if (plugin.hasMcp) {
    risks.push({
      id: "mcp-external",
      level: "warning",
      label: "含 MCP 服务器:会让模型连接外部服务",
      detail: "MCP 服务器代表模型可以调用本机/远端工具。装完后建议在「连接器」里逐条确认它能做什么。",
    });
  }
  if (action !== "install") {
    risks.push({
      id: "overwrite-existing",
      level: "warning",
      label: action === "upgrade" ? "升级会覆盖当前已安装版本" : "重装会覆盖当前已安装的目录",
      detail: "覆盖前无法自动回滚到旧版本,除非你保留了原来的包内容。",
    });
  }
  if (sourceKind === "remote" && !plugin.remoteRef) {
    risks.push({
      id: "remote-unpinned",
      level: "warning",
      label: "远程源未固定版本",
      detail: `装到的是源上当时的版本(${plugin.remoteUrl || source.sourceUrlOrPath})。要可复现请让源声明 remoteRef(tag / commit)。`,
    });
  }
  if (sourceKind === "local") {
    risks.push({
      id: "local-untracked",
      level: "warning",
      label: "本机目录源:内容以该目录为准",
      detail: "安装读的是你磁盘上的目录,之后那个目录被改动/删除都不会有提示。",
    });
  }

  const catalog = options?.catalogEntry ?? findPiPackageCatalogEntry(plugin.name);
  const takeover = catalog && catalog.passthrough
    ? { capability: catalog.capability, capabilityLabel: catalog.capabilityLabel, owner: catalog.owner }
    : null;
  if (takeover) {
    risks.push({
      id: "capability-takeover",
      level: "warning",
      label: `会接管「${takeover.capabilityLabel}」能力`,
      detail: `安装后 NinIDE 优先使用原生 pi 实现(capability: ${takeover.capability},owner: ${takeover.owner}),内置实现退回备用。卸载即可恢复。`,
    });
  }

  return {
    pluginName: plugin.name,
    version: plugin.version ?? null,
    installedVersion: plugin.installedVersion ?? null,
    action,
    sourceName: source.sourceName,
    sourceKind,
    sourceLocation: source.sourceUrlOrPath ?? "",
    facts,
    risks,
    blockers,
    takeover,
     
    requiresConfirmation: risks.length > 0 || action !== "install",
  };
}
