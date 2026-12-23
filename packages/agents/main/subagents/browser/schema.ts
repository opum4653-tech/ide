/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { z } from "zod";

export const BrowserTaskInputSchema = z.object({
  goal: z.string().min(1),
  url: z.string().url().optional(),
  maxSteps: z.number().int().min(1).max(50).default(15),
});

export const BrowserTaskOutputSchema = z.object({
  status: z.enum(["completed", "blocked", "failed"]),
  summary: z.string(),
  finalUrl: z.string().optional(),
});

export type BrowserTaskInput = z.infer<typeof BrowserTaskInputSchema>;
export type BrowserTaskOutput = z.infer<typeof BrowserTaskOutputSchema>;
