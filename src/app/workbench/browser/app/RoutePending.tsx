/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo } from "react";
import { Skeleton } from "@app/ui-primitives";

export const RoutePending = memo(function RoutePending({
  label = "Loading",
}: {
  label?: string;
}) {
  return (
    <div
      className="route-pending"
      role="status"
      aria-label={label}
      aria-live="polite"
      aria-busy="true"
    >
      <Skeleton count={4} height={22} containerClassName="route-pending__skeleton" />
    </div>
  );
});
