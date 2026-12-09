/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const PLACEHOLDER_ROUTE_LABELS = [] as const;
export type PlaceholderRouteLabel = (typeof PLACEHOLDER_ROUTE_LABELS)[number];

export function isPlaceholderRouteLabel(value: unknown): value is PlaceholderRouteLabel {
  return typeof value === "string"
    && (PLACEHOLDER_ROUTE_LABELS as readonly string[]).includes(value);
}
