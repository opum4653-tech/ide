/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ReactNode } from "react";
import { PlanModeBanner } from "@ninide/ui-shell";
import { StatusIndicator } from "@/components/StatusIndicator";
import { ProjectAnalysisBanner } from "./ProjectAnalysisBanner";
import type { Plan } from "@ninide/shared-types";
import type { MessageError } from "@ninide/ui-state/session-store";
import { formatPiError } from "@ninide/platform/error-format";

export type ExtensionUi = {
  statuses?: Record<string, string>;
  widgets?: Record<string, string[]>;
  workingMessage?: string;
  workingVisible?: boolean;
  workingIndicator?: unknown;
  hiddenThinkingLabel?: string;
  toolsExpanded?: boolean;
};

export type ChatViewBannerStackProps = {
  extensionUi?: ExtensionUi;
  workspaceCwd?: string | null;
  error: Error | string | null;
   
  canRetry: boolean;
  onRetry: () => void | Promise<void>;
  onCloseError: () => void;
  planMode: boolean;
  plan?: Plan;
   
  onPlanExit: () => void;
  onToast?: (msg: string) => void;
};

export function ChatViewBannerStack(props: ChatViewBannerStackProps) {
  const items: ReactNode[] = [];

  if (props.workspaceCwd) {
    items.push(<ProjectAnalysisBanner workspaceCwd={props.workspaceCwd} key="project-analysis" />);
  }

  if (props.extensionUi && Object.keys(props.extensionUi.widgets ?? {}).length > 0) {
    items.push(
      <div className="chatview__extension-widgets" aria-label="Pi extension widgets" key="widgets">
        {Object.entries(props.extensionUi.widgets!).map(([key, lines]) => (
          <div className="chatview__extension-widget" key={key}>
            {lines.map((line) => (
              <div key={line}>{line}</div>
            ))}
          </div>
        ))}
      </div>,
    );
  }
  if (props.extensionUi && Object.keys(props.extensionUi.statuses ?? {}).length > 0) {
    items.push(
      <div className="chatview__extension-status" aria-label="Pi extension status" key="status">
        {Object.values(props.extensionUi.statuses!).join(" · ")}
      </div>,
    );
  }
  if (props.extensionUi?.workingVisible) {
    items.push(
      <div
        className="chatview__extension-working"
        role="status"
        aria-label="Pi extension activity"
        key="working"
      >
        <span className="chatview__extension-working-dot" aria-hidden="true" />
        <span className="ob-shining-text">
          {props.extensionUi.workingMessage ||
            props.extensionUi.hiddenThinkingLabel ||
            "Pi extension is working"}
        </span>
        {props.extensionUi.toolsExpanded && (
          <span className="chatview__extension-working-tools">Tools expanded</span>
        )}
      </div>,
    );
  }
  items.push(<StatusIndicator connection="unknown" key="indicator" />);
  if (props.error) {
    items.push(
      <div className="chatview__error-banner" role="alert" key="error">
        <span className="chatview__error-text" style={{ whiteSpace: "pre-wrap" }}>
          {formatPiError(props.error as never) ?? String(props.error)}
        </span>
        {props.canRetry && (
          <button
            className="chatview__error-retry"
            onClick={() => void props.onRetry()}
            aria-label="Retry the last message"
            title="Retry the last message"
            data-testid="chatview-error-retry"
          >
            Retry
          </button>
        )}
        <button
          className="chatview__error-close"
          onClick={props.onCloseError}
          aria-label="Dismiss error"
          title="Close"
        >
          ×
        </button>
      </div>,
    );
  }
  if (props.planMode) {
    items.push(
      <PlanModeBanner
        plan={props.plan}
        visible={props.planMode}
        onExit={props.onPlanExit}
        onToast={props.onToast}
        key="plan-banner"
      />,
    );
  }

  return <>{items}</>;
}
