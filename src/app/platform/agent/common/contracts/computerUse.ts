/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type { ComputerUseCursorThemeId } from "./cursorThemes";
export type ComputerUseControlStrategy = "hybrid_vision" | "uia_ocr" | "browser_only";

export interface ComputerUseBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ComputerUseDisplayInfo {
  id: string;
  label: string;
  bounds: ComputerUseBounds;
  workArea: ComputerUseBounds;
  scaleFactor: number;
  isPrimary: boolean;
}

export interface ComputerUseUiNode {
  refId: string;
  name: string;
  controlType: string;
  automationId?: string;
  className?: string;
  bounds: ComputerUseBounds;
  isEnabled: boolean;
  isOffscreen: boolean;
  isPassword: boolean;
  valuePreview?: string;
  patterns: string[];
}

export interface ComputerUseWindowSummary {
  hwnd: string;
  title: string;
  processName?: string;
  pid?: number;
  bounds: ComputerUseBounds;
  isMinimized: boolean;
  isForeground: boolean;
  isHung?: boolean;
}

export interface ComputerUseOcrLine {
  text: string;
  bounds: ComputerUseBounds;
}

export interface ComputerUseObservation {
  capturedAt: number;
  display: ComputerUseDisplayInfo;
  displays: ComputerUseDisplayInfo[];
  cursorPosition: { x: number; y: number };
  activeWindow: ComputerUseWindowSummary | null;
  windows: ComputerUseWindowSummary[];
  uiNodes: ComputerUseUiNode[];
  passwordRedactedCount: number;
  ocrLines?: ComputerUseOcrLine[];
  screenshot?: {
    mimeType: "image/png" | "image/jpeg";
    base64: string;
    logicalWidth: number;
    logicalHeight: number;
    imageWidth: number;
    imageHeight: number;
    hash: string;
    unchangedSinceLast: boolean;
  };
}

export type ComputerUseActionInput =
  | { kind: "observe"; includeScreenshot?: boolean; includeUiTree?: boolean; includeOcr?: boolean; windowTitle?: string; prevHash?: string }
  | { kind: "click"; x: number; y: number; button?: "left" | "right" | "middle"; clickCount?: 1 | 2; normalized?: boolean; displayId?: string; reason: string }
  | { kind: "move"; x: number; y: number; normalized?: boolean; displayId?: string; reason?: string }
  | { kind: "drag"; fromX: number; fromY: number; toX: number; toY: number; normalized?: boolean; displayId?: string; reason: string }
  | { kind: "scroll"; x?: number; y?: number; deltaX?: number; deltaY: number; normalized?: boolean; reason: string }
  | { kind: "type"; text: string; pressEnter?: boolean; reason: string }
  | { kind: "key"; keys: string[]; reason: string }
  | { kind: "uiaInvoke"; refId?: string; name?: string; automationId?: string; value?: string; reason: string }
  | { kind: "focusWindow"; hwnd?: string; title?: string; processName?: string; launchApp?: string; args?: string[]; reason: string }
  | { kind: "wait"; durationMs: number; reason?: string };

export interface ComputerUseActionOutcome {
  ok: boolean;
  interruptedBy?: "user_takeover" | "emergency_stop" | "aborted";
  error?: string;
  appliedPosition?: { x: number; y: number };
  detail?: string;
}

export interface ComputerUseOverlayUpdate {
  visible: boolean;
  x?: number;
  y?: number;
  label?: string;
  highlightBounds?: ComputerUseBounds;
  status?: "observing" | "acting" | "paused_user" | "stopped" | "idle";
}

export interface ComputerUseHostPort {
  isSupported(): boolean;
  observe(options?: {
    includeScreenshot?: boolean;
    includeUiTree?: boolean;
    includeOcr?: boolean;
    windowTitle?: string;
    prevHash?: string;
  }): Promise<ComputerUseObservation>;
  executeAction(action: ComputerUseActionInput): Promise<ComputerUseActionOutcome>;
  setOverlayState(update: ComputerUseOverlayUpdate): Promise<void>;
  checkInterrupt(): { interrupted: boolean; reason?: "user_takeover" | "emergency_stop" };
  clearInterrupt(): Promise<void> | void;
  pauseMonitoring?(): Promise<void> | void;
}
