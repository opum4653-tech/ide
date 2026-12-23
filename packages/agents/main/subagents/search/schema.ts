/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { z } from "zod";

export const SearchTaskInputSchema = z.object({
  query: z.string().min(1),
  scope: z.string().optional(),
  maxResults: z.number().int().min(1).max(200).default(30),
});

export const SearchTaskOutputSchema = z.object({
  summary: z.string(),
  matches: z.array(
    z.object({
      path: z.string(),
      line: z.number().int().min(1).optional(),
      snippet: z.string(),
    }),
  ),
});

export type SearchTaskInput = z.infer<typeof SearchTaskInputSchema>;
export type SearchTaskOutput = z.infer<typeof SearchTaskOutputSchema>;
