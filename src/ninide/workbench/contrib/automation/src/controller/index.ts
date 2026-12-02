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

export { AutomationPanel } from "../components/AutomationPanel";
export type { AutomationPanelProps } from "../components/AutomationPanel";
export { TasksPanel } from "../components/TasksPanel";
export type { TasksPanelProps } from "../components/TasksPanel";
export { PlanPanel } from "../components/PlanPanel";
export { SessionTasksPanel } from "../components/SessionTasksPanel";
export type { SessionTasksPanelProps } from "../components/SessionTasksPanel";
export type { PlanPanelProps } from "../components/PlanPanel";
export { QueuePanel } from "../components/QueuePanel";
export type { QueuePanelProps } from "../components/QueuePanel";

export { AutomationEditPage } from "../components/AutomationEditPage";
export { WorkflowCanvas, workflowStepLabel } from "../components/WorkflowCanvas";
export type { WorkflowCanvasProps, WorkflowStep, WorkflowStepKind } from "../components/WorkflowCanvas";
export type { ModelOption } from "../components/AutomationEditPage";
export { AutomationTemplateGrid } from "../components/AutomationTemplateGrid";
export { AutomationPermissionConfirmDialog } from "../components/AutomationPermissionConfirmDialog";
export { AutomationPermissionPicker } from "../components/AutomationPermissionPicker";
export { ConnectorSelector } from "../components/ConnectorSelector";
export type { ConnectorOption } from "../components/ConnectorSelector";

export { Checkbox, Switch, Segmented } from "../components/controls";
export type { CustomSelectOption } from "../components/controls";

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
