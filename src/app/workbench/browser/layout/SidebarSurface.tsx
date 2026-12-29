/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Sidebar } from "@app/sidebar";
import { Resizable } from "@app/primitives";
import { useSlotComponent } from "../app/slotBridge";

export function SidebarSurface(props: React.ComponentProps<typeof Sidebar>) {
  const Component = useSlotComponent("sidebar", Sidebar);
  return (
    <Resizable
      edge="right"
      min={190}
      max={420}
      maxViewportFraction={0.26}
      defaultWidth={240}
      storageKey="app.sidebar.panelWidth"
      collapsible
      snapThreshold={115}
      onCollapse={props.onToggleCollapse}
      className="app__sidebar-shell"
      handleClassName="app__sidebar-handle"
      handleLabel="Drag to resize sidebar"
    >
      <Component {...props} />
    </Resizable>
  );
}
