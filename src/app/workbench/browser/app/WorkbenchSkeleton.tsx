/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/*---------------------------------------------------------------------------------------------
 *  File: src/features/app/WorkbenchSkeleton.tsx
 *  Role: Layout-matched loading skeleton for the main workbench pane.
 *  Consumers: src/features/app/AppShell.tsx (MainContent while `init` is still resolving).
 *  Integration: Shimmer comes from `react-loading-skeleton` via `@app/primitives`.
 *               The real sidebar renders its own loading state in `.app__sidebar-shell`, so
 *               this skeleton only fills `.app__main` (stage + composer) without a duplicate sidebar.
 *--------------------------------------------------------------------------------------------*/

import { memo } from "react";
import { Skeleton } from "@app/primitives";

export const WorkbenchSkeleton = memo(function WorkbenchSkeleton() {
  return (
    <div
      className="workbench-skeleton"
      role="status"
      aria-label="Loading workbench"
      aria-live="polite"
      aria-busy="true"
    >
      <section className="workbench-skeleton__main" aria-hidden="true">
        <div className="workbench-skeleton__stage">
          <Skeleton width={44} height={40} borderRadius={10} />
          <Skeleton width={228} height={20} borderRadius={6} />
          <Skeleton width={168} height={11} borderRadius={4} />
          <div className="workbench-skeleton__composer">
            <Skeleton height={104} borderRadius="var(--wb-composer-radius, 26px)" />
          </div>
        </div>
      </section>
    </div>
  );
});
