/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { withFileWriteLock } from "../fs/workspace/fileWriteQueue";
import { resolveActiveCwd, resolveToolPath } from "../fs/workspace/paths";
import { registerGuardedTool } from "../common/toolSafety";
import { cellSourceText, parseNotebookFile, resolveCellId } from "./inspect";

function runPythonCell(
  code: string,
  cwd: string,
  timeoutMs = 30_000,
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const candidates = process.platform === "win32" ? ["python", "py"] : ["python3", "python"];
  return new Promise((resolvePromise) => {
    const attempt = (idx: number) => {
      if (idx >= candidates.length) {
        resolvePromise({ stdout: "", stderr: "Python executable not found in PATH.", exitCode: 127 });
        return;
      }
      execFile(
        candidates[idx]!,
        ["-c", code],
        { cwd, timeout: timeoutMs, maxBuffer: 2 * 1024 * 1024 },
        (err, stdout, stderr) => {
          if (err && (err as NodeJS.ErrnoException).code === "ENOENT") {
            attempt(idx + 1);
            return;
          }
          const exitCode = typeof (err as { code?: unknown } | null)?.code === "number"
            ? Number((err as { code: number }).code)
            : err ? 1 : 0;
          resolvePromise({ stdout: stdout ?? "", stderr: stderr ?? "", exitCode });
        },
      );
    };
    attempt(0);
  });
}

export function registerNotebookRunTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "notebookRunCell",
    label: "Run notebook cell",
    description: "Execute a Python code cell in an .ipynb notebook, record its stdout/stderr outputs back into the file, and return the output.",
    access: "exec",
    timeoutMs: 45_000,
    parameters: {
      type: "object",
      properties: {
        filePath: { type: "string", description: "Path to the .ipynb file" },
        cellId: { type: "string", description: "ID of the code cell to execute" },
      },
      required: ["filePath", "cellId"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const absPath = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.filePath);
      const cellId = String(params.cellId ?? "").trim();
      const doc = await parseNotebookFile(absPath);
      const cells = [...(doc.cells ?? [])];
      const idx = cells.findIndex((c, i) => resolveCellId(c, i) === cellId);
      if (idx === -1) throw new Error(`Cell '${cellId}' not found in ${absPath}.`);
      const target = cells[idx]!;
      if (target.cell_type !== "code") {
        throw new Error(`Cell '${cellId}' is '${target.cell_type}', not a code cell.`);
      }

      const code = cellSourceText(target);
      const res = await runPythonCell(code, dirname(absPath));
      const nextOutputs: NonNullable<typeof target.outputs> = [];
      if (res.stdout) {
        nextOutputs.push({ output_type: "stream", name: "stdout", text: res.stdout.split(/(?<=\n)/) });
      }
      if (res.stderr) {
        nextOutputs.push({ output_type: "stream", name: "stderr", text: res.stderr.split(/(?<=\n)/) });
      }

      const maxExec = cells.reduce(
        (acc, c) => (typeof c.execution_count === "number" ? Math.max(acc, c.execution_count) : acc),
        0,
      );
      cells[idx] = {
        ...target,
        execution_count: maxExec + 1,
        outputs: nextOutputs,
      };

      await withFileWriteLock(absPath, async () => {
        await writeFile(absPath, `${JSON.stringify({ ...doc, cells }, null, 2)}\n`, "utf8");
      });

      const summary = [
        `Executed cell '${cellId}' (exitCode=${res.exitCode}, executionCount=${maxExec + 1})`,
        res.stdout ? `stdout:\n${res.stdout.trimEnd()}` : "",
        res.stderr ? `stderr:\n${res.stderr.trimEnd()}` : "",
      ]
        .filter(Boolean)
        .join("\n\n");

      return {
        content: [{ type: "text", text: summary }],
        details: { ok: res.exitCode === 0, cellId, exitCode: res.exitCode },
      };
    },
  });
}
