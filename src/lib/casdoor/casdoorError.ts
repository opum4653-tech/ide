/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type CasdoorFailureKind = "unconfigured" | "network" | "denied" | "unknown";

export function classifyCasdoorFailure(raw: string): CasdoorFailureKind {
  const text = (raw ?? "").toLowerCase();
  if (!text) return "unknown";
  if (
    text.includes("配置无效") ||
    text.includes("not configured") ||
    text.includes("invalid config") ||
    text.includes("issuer")
  ) {
    return "unconfigured";
  }
  if (
    text.includes("timeout") ||
    text.includes("econnrefused") ||
    text.includes("enotfound") ||
    text.includes("network") ||
    text.includes("fetch failed") ||
    text.includes("网络")
  ) {
    return "network";
  }
  if (text.includes("denied") || text.includes("拒绝") || text.includes("forbidden")) {
    return "denied";
  }
  return "unknown";
}

export function humanizeCasdoorError(raw: string): string {
  const text = String(raw ?? "").replace(/^Error:\s*/, "").trim();
  switch (classifyCasdoorFailure(text)) {
    case "unconfigured":
      return "企业身份服务还没配置:在「设置 → 账户管理」填写 issuer 与 client ID 后即可登录";
    case "network":
      return `连不上企业身份服务,请检查网络或服务地址(${text})`;
    case "denied":
      return `企业身份服务拒绝了这次授权(${text})`;
    default:
      return text || "登录失败,请稍后重试";
  }
}
