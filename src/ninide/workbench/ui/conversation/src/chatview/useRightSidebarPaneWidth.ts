/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect } from "react";

interface RightSidebarPaneWidthOptions {
  visible: boolean;
  planOpen: boolean;
  tasksOpen: boolean;
}

const SIDE_PANEL_WIDTH = 340;
const WIDTH_PROPERTY = "--ninide-chat-sidepane-width";

export function useRightSidebarPaneWidth({
  visible,
  planOpen,
  tasksOpen,
}: RightSidebarPaneWidthOptions) {
  useEffect(() => {
    if (typeof document === "undefined") return;

    const width = (planOpen ? SIDE_PANEL_WIDTH : 0) + (tasksOpen ? SIDE_PANEL_WIDTH : 0);

    if (visible && width > 0) {
      document.documentElement.style.setProperty(WIDTH_PROPERTY, `${width}px`);
    } else {
      document.documentElement.style.removeProperty(WIDTH_PROPERTY);
    }

    return () => {
      document.documentElement.style.removeProperty(WIDTH_PROPERTY);
    };
  }, [planOpen, tasksOpen, visible]);
}
