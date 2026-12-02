/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Component, type ReactNode } from "react";

export interface ThemeBoundaryProps {
   
  fallback: ReactNode;
  children: ReactNode;
}

interface ThemeBoundaryState {
  failed: boolean;
}

export class ThemeBoundary extends Component<ThemeBoundaryProps, ThemeBoundaryState> {
  constructor(props: ThemeBoundaryProps) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError(): ThemeBoundaryState {
    return { failed: true };
  }

  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
