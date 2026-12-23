/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { z } from "zod";

export const ExecutionTaskInputSchema = z.object({
  command: z.string().min(1),
  cwd: z.string().optional(),
  timeoutMs: z.number().int().min(1000).max(600000).default(120000),
});

export const ExecutionTaskOutputSchema = z.object({
  exitCode: z.number().int(),
  summary: z.string(),
  stdoutTail: z.string().optional(),
  stderrTail: z.string().optional(),
});

export type ExecutionTaskInput = z.infer<typeof ExecutionTaskInputSchema>;
export type ExecutionTaskOutput = z.infer<typeof ExecutionTaskOutputSchema>;
