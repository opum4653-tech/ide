/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const PANEL_DEFAULT_WIDTH = 380;
 
export const PANEL_MIN_WIDTH = 280;
 
export const PANEL_MAX_VIEWPORT_RATIO = 0.6;
 
export const CHAT_MIN_WIDTH = 320;
 
export const NAV_DEFAULT_WIDTH = 200;
export const NAV_MIN_WIDTH = 140;
export const NAV_MAX_WIDTH = 360;
 
export const NAV_COLLAPSED_WIDTH = 36;
 
export const NAV_SASH_WIDTH = 5;
 
export const MAIN_MIN_WIDTH = 260;

export type PanelLayoutMode = "split" | "nav" | "main";

export interface PanelLayoutInput {
   
  desiredWidth: number;
   
  desiredNavWidth: number;
   
  viewportWidth: number;

  containerWidth?: number;
   
  userCollapsed?: boolean;
   
  pinned?: boolean;
}

export interface PanelLayout {
   
  width: number;
   
  navWidth: number;
   
  mainWidth: number;
   
  narrow: boolean;
   
  navCollapsed: boolean;
}

function finite(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export function maxPanelWidth(viewportWidth: number, containerWidth?: number): number {
  const vw = finite(viewportWidth, 1280);
  const caps = [vw * PANEL_MAX_VIEWPORT_RATIO];
  const container = Number.isFinite(containerWidth) ? (containerWidth as number) : 0;
  if (container > 0) caps.push(container - CHAT_MIN_WIDTH);
  return Math.max(PANEL_MIN_WIDTH, Math.min(...caps));
}

export function clampPanelWidth(
  desiredWidth: number,
  viewportWidth: number,
  containerWidth?: number,
): number {
  const desired = finite(desiredWidth, PANEL_DEFAULT_WIDTH);
  return Math.min(
    Math.max(desired, PANEL_MIN_WIDTH),
    maxPanelWidth(viewportWidth, containerWidth),
  );
}

export function clampNavWidth(desiredNavWidth: number, panelWidth: number): number {
  const desired = finite(desiredNavWidth, NAV_DEFAULT_WIDTH);
  const room = panelWidth - NAV_SASH_WIDTH - MAIN_MIN_WIDTH;
  const upper = Math.max(NAV_MIN_WIDTH, Math.min(NAV_MAX_WIDTH, room));
  return Math.min(Math.max(desired, NAV_MIN_WIDTH), upper);
}

export function resolvePanelLayout(input: PanelLayoutInput): PanelLayout {
  const width = clampPanelWidth(
    input.desiredWidth,
    input.viewportWidth,
    input.containerWidth,
  );
  const navWidth = clampNavWidth(input.desiredNavWidth, width);
  const mainWidth = width - navWidth - NAV_SASH_WIDTH;
  const pinned = Boolean(input.pinned);
  const narrow = !pinned && mainWidth < MAIN_MIN_WIDTH;
  return {
    width,
    navWidth,
    mainWidth,
    narrow,
    navCollapsed: !pinned && Boolean(input.userCollapsed) && !narrow,
  };
}

export function resolvePanelMode(options: {
  narrow: boolean;
  listDetailView: boolean;
  hasSelection: boolean;
  forceList?: boolean;
}): PanelLayoutMode {
  if (!options.narrow) return "split";
  if (!options.listDetailView) return "main";
  if (options.hasSelection && !options.forceList) return "main";
  return "nav";
}
