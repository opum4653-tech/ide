/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SlotMap } from "@ninide/ui-slots";

export type { SlotMap };

declare module "@ninide/ui-slots" {
  interface SlotMap {

    "overlay.tasks": { kind: "single"; scope: "root" };
  }
}

export { AutomationPanel } from "./AutomationPanel";
export type { AutomationPanelProps } from "./AutomationPanel";
export { TasksPanel } from "./TasksPanel";
export type { TasksPanelProps } from "./TasksPanel";
export { PlanPanel } from "./PlanPanel";
export { SessionTasksPanel } from "./SessionTasksPanel";
export type { SessionTasksPanelProps } from "./SessionTasksPanel";
export type { PlanPanelProps } from "./PlanPanel";
export { QueuePanel } from "./QueuePanel";
export type { QueuePanelProps } from "./QueuePanel";

export { AutomationEditPage } from "./AutomationEditPage";
export { WorkflowCanvas, workflowStepLabel } from "./WorkflowCanvas";
export type { WorkflowCanvasProps, WorkflowStep, WorkflowStepKind } from "./WorkflowCanvas";
export type { ModelOption } from "./AutomationEditPage";
export { AutomationTemplateGrid } from "./AutomationTemplateGrid";
export { AutomationPermissionConfirmDialog } from "./AutomationPermissionConfirmDialog";
export { AutomationPermissionPicker } from "./AutomationPermissionPicker";
export { ConnectorSelector } from "./ConnectorSelector";
export type { ConnectorOption } from "./ConnectorSelector";

export { Checkbox, Switch, Segmented } from "./controls";
export type { CustomSelectOption } from "./controls";

export {
  AUTOMATION_TEMPLATES,
  ALL_DAYS,
  type AutomationTemplate,
  type WeekdayCode,
} from "./templateConfig";
export {
  DAY_LABELS,
  automationFromDraft,
  buildDraft,
  describeSchedule,
  describeValidity,
  draftFromAutomation,
  formatRunTime,
  scheduledAtIso,
  startsInLabel,
  validateDraft,
  type AutomationDraft,
} from "./scheduleUtils";

export { usePermissionConfirm } from "./usePermissionConfirm";
