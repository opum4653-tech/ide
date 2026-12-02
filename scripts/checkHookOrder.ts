#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import ts from "../node_modules/typescript/lib/typescript.js";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(fileURLToPath(import.meta.url), "../..");
const SCAN_ROOTS = ["src/ninide/workbench/contrib", "src/ninide/workbench/browser", "src/ninide/code"];
const HOOK_NAMES = new Set([
  "useState", "useEffect", "useMemo", "useCallback", "useRef", "useContext",
  "useLayoutEffect", "useReducer", "useSyncExternalStore", "useId",
   
  "useT", "useLocale", "useLocaleName", "useTheme", "useThemeSnapshot",
  "useShortcut", "useSlotComponent", "useSlotComponents", "useAgentPaths",
  "useRendererContributions", "useRendererSlot", "useUnifiedTabs",
  "useNowTick", "useRowPanelNav", "useSessionStore", "useGitStatus",
]);

function walk(dir, acc = []) {
  let entries;
  try { entries = readdirSync(dir); } catch { return acc; }
  for (const entry of entries) {
    const p = join(dir, entry);
    let st;
    try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) {
      if (!/__tests__|node_modules|dist|_archive/.test(entry)) walk(p, acc);
      continue;
    }
    if (entry.endsWith(".tsx")) acc.push(p);
  }
  return acc;
}

function topLevelEvents(body, sf) {
  const events = [];
  const hookScan = (n) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && HOOK_NAMES.has(n.expression.text)) {
      events.push({ kind: "hook", pos: n.getStart(sf), line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1, name: n.expression.text });
    }
    if (!ts.isFunctionLike(n)) ts.forEachChild(n, hookScan);
  };
  const scanStmt = (stmt) => {
    if (ts.isReturnStatement(stmt) && stmt.expression !== undefined) {
      events.push({ kind: "return", pos: stmt.getStart(sf), line: sf.getLineAndCharacterOfPosition(stmt.getStart(sf)).line + 1, text: stmt.getText(sf).replace(/\s+/g, " ").slice(0, 60) });
      return;
    }
    if (ts.isIfStatement(stmt)) {

      for (const branch of [stmt.thenStatement, stmt.elseStatement]) {
        if (branch && ts.isReturnStatement(branch) && branch.expression !== undefined) {
          events.push({ kind: "return", pos: branch.getStart(sf), line: sf.getLineAndCharacterOfPosition(branch.getStart(sf)).line + 1, text: stmt.getText(sf).replace(/\s+/g, " ").slice(0, 60) });
        }
      }
       
      if (stmt.thenStatement && ts.isBlock(stmt.thenStatement)) stmt.thenStatement.statements.forEach(scanStmt);
      if (stmt.elseStatement && ts.isBlock(stmt.elseStatement)) stmt.elseStatement.statements.forEach(scanStmt);
      return;
    }
    ts.forEachChild(stmt, hookScan);
  };
  if (ts.isBlock(body)) body.statements.forEach(scanStmt);
  return events.sort((a, b) => a.pos - b.pos);
}

const findings = [];
for (const root of SCAN_ROOTS) {
  for (const path of walk(join(repoRoot, root))) {
    const sf = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
    const visit = (node) => {
      if (ts.isFunctionLike(node) && node.body && ts.isBlock(node.body)) {
        let hasJsx = false;
        const jsxCheck = (n) => {
          if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) hasJsx = true;
          if (!hasJsx) ts.forEachChild(n, jsxCheck);
        };
        node.forEachChild(jsxCheck);
        if (hasJsx) {
          const events = topLevelEvents(node.body, sf);
          for (let i = 0; i < events.length; i += 1) {
            if (events[i].kind !== "return") continue;
            const nextHook = events.slice(i + 1).find((e) => e.kind === "hook");
            if (nextHook) {
              findings.push({ path: relative(repoRoot, path), returnLine: events[i].line, hookLine: nextHook.line, hook: nextHook.name, ret: events[i].text });
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
}

if (findings.length) {
  const seen = new Set();
  console.error("Hook order gate failed: top-level hook called after early return (causes React #300 in production):");
  for (const f of findings) {
    const key = `${f.path}:${f.returnLine}`;
    if (seen.has(key)) continue;
    seen.add(key);
    console.error(`  ${f.path}:${f.returnLine} "${f.ret}" -> hook ${f.hook}@${f.hookLine}`);
  }
  process.exit(1);
}
console.log("Hook order gate passed: no top-level hooks appear after component return.");
