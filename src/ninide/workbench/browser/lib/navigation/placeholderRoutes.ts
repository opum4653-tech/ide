/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const EXPERTS_ROUTE_LABEL = "Experts" as const;

export const PLACEHOLDER_ROUTE_LABELS = [EXPERTS_ROUTE_LABEL] as const;
export type PlaceholderRouteLabel = (typeof PLACEHOLDER_ROUTE_LABELS)[number];

export function isPlaceholderRouteLabel(value: unknown): value is PlaceholderRouteLabel {
  return typeof value === "string"
    && (PLACEHOLDER_ROUTE_LABELS as readonly string[]).includes(value);
}
