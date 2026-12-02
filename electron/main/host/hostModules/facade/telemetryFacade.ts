/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { assistantMessageText as assistantMessageTextImpl } from "../teamRunner";
import { formatBranchSummaryText as formatBranchSummaryTextImpl } from "../sessionStore";

export function buildTelemetryFacade() {
  return {
    telemetrySink: () => undefined,
    assistantMessageText: (messages: unknown): string =>
      assistantMessageTextImpl(messages as never),
    formatBranchSummaryText: (messages: unknown, options?: unknown): string | null =>
      formatBranchSummaryTextImpl(
        messages as never,
        options as never,
      ),
  };
}
