/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { z } from "zod";

export const OrchestrationTaskInputSchema = z.object({
  objective: z.string().min(1),
  constraints: z.array(z.string()).default([]),
});

export const OrchestrationTaskOutputSchema = z.object({
  summary: z.string(),
  steps: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      assignee: z.string(),
      dependsOn: z.array(z.string()).default([]),
    }),
  ),
});

export type OrchestrationTaskInput = z.infer<typeof OrchestrationTaskInputSchema>;
export type OrchestrationTaskOutput = z.infer<typeof OrchestrationTaskOutputSchema>;
