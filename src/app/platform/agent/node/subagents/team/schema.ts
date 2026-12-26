/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { z } from "zod";

export const TeamTaskInputSchema = z.object({
  teamId: z.string().min(1),
  objective: z.string().min(1),
  maxMembers: z.number().int().min(1).max(12).default(4),
});

export const TeamTaskOutputSchema = z.object({
  teamId: z.string(),
  status: z.enum(["completed", "partial", "failed"]),
  summary: z.string(),
  completedTasks: z.number().int().min(0),
});

export type TeamTaskInput = z.infer<typeof TeamTaskInputSchema>;
export type TeamTaskOutput = z.infer<typeof TeamTaskOutputSchema>;
