/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createRequire } from "node:module";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { resolveActiveCwd, resolveToolPath } from "../fs/workspace/paths";
import { registerGuardedTool } from "../common/toolSafety";

const nodeRequire = createRequire(import.meta.url);
const { DatabaseSync: DatabaseSyncCtor } = nodeRequire("node:sqlite") as {
  DatabaseSync: new (path: string, opts?: { readOnly?: boolean }) => DatabaseSync;
};

const READONLY_SQL_RE = /^\s*(SELECT|PRAGMA|WITH|EXPLAIN)\b/i;

function openDb(absPath: string, readOnly: boolean): DatabaseSync {
  return new DatabaseSyncCtor(absPath, { readOnly });
}

export function registerSqliteTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "dbSchema",
    label: "Inspect SQLite schema",
    description: "Inspect tables, views, columns, and indexes in any SQLite (.sqlite/.db) database.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        dbPath: { type: "string", description: "Path to .sqlite or .db file" },
      },
      required: ["dbPath"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const absPath = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.dbPath);
      const db = openDb(absPath, true);
      try {
        const objects = db
          .prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name")
          .all() as Array<{ type: string; name: string; sql: string | null }>;
        const tables = objects
          .filter((o) => o.type === "table")
          .map((t) => {
            const safeName = t.name.replace(/"/g, '""');
            const columns = db.prepare(`PRAGMA table_info("${safeName}")`).all();
            return { name: t.name, sql: t.sql, columns };
          });
        return {
          content: [{ type: "text", text: JSON.stringify({ dbPath: absPath, tables, indexesAndViews: objects.filter((o) => o.type !== "table") }, null, 2) }],
          details: { ok: true, tableCount: tables.length },
        };
      } finally {
        db.close();
      }
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "dbQuery",
    label: "Query SQLite (read-only)",
    description: "Execute a validated read-only SQL SELECT/PRAGMA/WITH/EXPLAIN query on a SQLite database.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        dbPath: { type: "string", description: "Path to .sqlite or .db file" },
        sql: { type: "string", description: "Read-only SQL statement (SELECT / PRAGMA / WITH / EXPLAIN)" },
        params: { type: "array", description: "Optional bound parameter values" },
        maxRows: { type: "number", description: "Row cap (default 200)" },
      },
      required: ["dbPath", "sql"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const absPath = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.dbPath);
      const sql = String(params.sql ?? "").trim();
      if (!READONLY_SQL_RE.test(sql)) {
        throw new Error("dbQuery only permits read-only SELECT, PRAGMA, WITH, or EXPLAIN queries.");
      }
      const bound = (Array.isArray(params.params) ? params.params : []) as SQLInputValue[];
      const maxRows = Math.max(1, Math.min(1000, Number(params.maxRows ?? 200)));
      const db = openDb(absPath, true);
      try {
        const rows = db.prepare(sql).all(...bound) as unknown[];
        const truncated = rows.length > maxRows;
        const slice = rows.slice(0, maxRows);
        return {
          content: [{ type: "text", text: JSON.stringify({ count: rows.length, truncated, rows: slice }, null, 2) }],
          details: { ok: true, count: rows.length, truncated },
        };
      } finally {
        db.close();
      }
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "dbExec",
    label: "Execute SQLite write/migration",
    description: "Execute DDL/DML SQL statements (CREATE, INSERT, UPDATE, DELETE) cleanly in a transaction.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        dbPath: { type: "string", description: "Path to .sqlite or .db file" },
        sql: { type: "string", description: "SQL statement(s) to execute" },
        params: { type: "array", description: "Optional positional parameter bindings (for single statement)" },
      },
      required: ["dbPath", "sql"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const absPath = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.dbPath);
      const sql = String(params.sql ?? "").trim();
      if (!sql) throw new Error("SQL string is required.");
      const bound = (Array.isArray(params.params) ? params.params : []) as SQLInputValue[];
      const db = openDb(absPath, false);
      try {
        if (bound.length > 0) {
          const info = db.prepare(sql).run(...bound);
          return {
            content: [{ type: "text", text: JSON.stringify(info, null, 2) }],
            details: { ok: true, changes: Number(info.changes ?? 0) },
          };
        }
        db.exec("BEGIN");
        try {
          db.exec(sql);
          db.exec("COMMIT");
        } catch (err) {
          db.exec("ROLLBACK");
          throw err;
        }
        return {
          content: [{ type: "text", text: `Executed SQL script successfully on ${absPath}.` }],
          details: { ok: true, dbPath: absPath },
        };
      } finally {
        db.close();
      }
    },
  });
}
