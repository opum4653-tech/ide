/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { z } from "zod";

export const HandoffTaskInputSchema = z.object({
  sourceSessionId: z.string().optional(),
  transcript: z.string().min(1),
});

export const HandoffTaskOutputSchema = z.object({
  summary: z.string(),
  openItems: z.array(z.string()).default([]),
  touchedFiles: z.array(z.string()).default([]),
});

export type HandoffTaskInput = z.infer<typeof HandoffTaskInputSchema>;
export type HandoffTaskOutput = z.infer<typeof HandoffTaskOutputSchema>;
