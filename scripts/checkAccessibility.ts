#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(import.meta.url), "../..");

const eslintBin =
  process.env.NINIDE_A11Y_ESLINT ?? join(repoRoot, "node_modules", ".bin", "eslint");

if (!existsSync(eslintBin)) {
  console.error(`找不到本地 eslint:${eslintBin}\n先跑 \`pnpm install\`。`);
  process.exit(1);
}

const files = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const targets = files.length ? files : ["src", "packages"];

const existing = targets.filter((t) => existsSync(join(repoRoot, t)));
if (existing.length === 0) {
  console.error(
    `指定的路径一个都不存在:${targets.join("、")} —— 门禁拒绝空跑。\n` +
      `（若这是 CI,请检查工作目录与上面的路径是否被重命名/移动。）`,
  );
  process.exit(1);
}

const eslint = spawnSync(eslintBin, [...existing, "--no-warn-ignored", "-f", "json"], {
  cwd: repoRoot,
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
});

if (eslint.error) {
  console.error(`无法启动 eslint:${eslint.error.message}`);
  process.exit(1);
}

if (eslint.status === 2) {
  console.error("eslint 自身执行失败(退出码 2),门禁无法判断,按失败处理:");
  console.error((eslint.stderr || eslint.stdout).slice(0, 2000));
  process.exit(1);
}

let report;
try {
  report = JSON.parse(eslint.stdout);
} catch {
  console.error("无法解析 eslint 的 JSON 输出:");
  console.error(eslint.stdout.slice(0, 2000) || eslint.stderr.slice(0, 2000));
  process.exit(1);
}

const byRule = new Map();
for (const file of report) {
  for (const msg of file.messages) {
    if (!msg.ruleId?.startsWith("jsx-a11y/")) continue;
    const rule = msg.ruleId;
    if (!byRule.has(rule)) byRule.set(rule, []);
     
    byRule.get(rule).push({
      path: relative(repoRoot, file.filePath),
      line: msg.line,
      column: msg.column,
    });
  }
}

const total = [...byRule.values()].reduce((a, list) => a + list.length, 0);

if (total === 0) {
  console.log("无障碍门禁通过:jsx-a11y 零告警。");
  process.exit(0);
}

console.error(`[a11y] ${total} 处 jsx-a11y 告警,分布在 ${byRule.size} 条规则:\n`);
for (const [rule, list] of [...byRule].sort((a, b) => b[1].length - a[1].length)) {
  console.error(`  ${list.length} 处  ${rule}`);
  for (const hit of list.slice(0, 10)) {
    console.error(`      ${hit.path}:${hit.line}:${hit.column}`);
  }
  if (list.length > 10) console.error(`      ... 另有 ${list.length - 10} 处`);
}
console.error(
  "\n请修真正的缺陷,不要加 eslint-disable-next-line jsx-a11y/*。\n" +
    "本仓库曾有 12+ 条这样的注释指向当时根本没启用的规则 —— 那不是修复,是掩盖。\n" +
    "如果某条确实是误报,把理由写进 eslint.config.ts 并在那里关闭该规则。",
);
process.exit(1);
