/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { forwardRef, useImperativeHandle } from "react";
import { TourModal, useTourController } from "@ninide/ui-onboarding";

export interface TourModalHostHandle {
   
  start: (index?: number) => void;
   
  stop: () => void;
}

export const TourModalHost = forwardRef<TourModalHostHandle>(function TourModalHost(_props, ref) {
  const tour = useTourController({ autoOpen: false });
  useImperativeHandle(
    ref,
    () => ({
      start: (index?: number) => tour.start(index ?? 0),
      stop: () => tour.stop(),
    }),
  );
  return <TourModal open={tour.open} steps={tour.steps} onFinish={tour.stop} onClose={tour.stop} />;
});
