/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { forwardRef } from "react";
import { createIcon } from "../Icon";

const CopyIconRaw = forwardRef<SVGSVGElement>((props, ref) => (
  <svg
    ref={ref}
    viewBox="0 0 16 16"
    fill="none"
    {...props}
  >
    <rect
      x="5.5"
      y="5.5"
      width="8"
      height="8"
      rx="1.5"
      stroke="currentColor"
      strokeWidth="1.4"
    />
    <path
      d="M10.5 3.5V3C10.5 2.44772 10.0523 2 9.5 2H3C2.44772 2 2 2.44772 2 3V9.5C2 10.0523 2.44772 10.5 3 10.5H3.5"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
    />
  </svg>
));
CopyIconRaw.displayName = "CopyIconRaw";

export const CopyIcon = createIcon(CopyIconRaw);
