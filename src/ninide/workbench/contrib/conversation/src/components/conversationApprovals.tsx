/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type ComponentType, type ReactNode } from "react";
import { renderSlotEntry, useSlotComponents } from "@ninide/ui-runtime/client";

export type ConversationApprovalProps = {
   
  sessionId?: string;

  pendingCount: number;
   
  blocked: boolean;
};

export function ConversationApprovals(props: ConversationApprovalProps): ReactNode {
  const impls = useSlotComponents("conversation.approvals");
  if (impls.length === 0) return null;
  return (
    <div
      className="conversation-approvals-extra"
      data-session={props.sessionId}
      data-pending={props.pendingCount}
      data-blocked={props.blocked ? "true" : "false"}
    >
      {impls.map((impl, index) => renderSlotEntry(impl, { ...props, key: index }))}
    </div>
  );
}

export type ConversationApprovalImpl = ComponentType<ConversationApprovalProps>;
