/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createPortal } from "react-dom";

import styles from "../../styles/TourSpotlight.module.css";

import type { TourRect } from "../controller/tourSteps";

export interface TourSpotlightProps {
   
  rect: TourRect | null;
  zIndex?: number;
   
  onScrimClick?(): void;
  className?: string;
}

export function TourSpotlight({
  rect,
  zIndex = 1800,
  onScrimClick,
  className,
}: TourSpotlightProps) {
  if (typeof document === "undefined") return null;

  const overlayClass = [styles.overlay, rect ? "" : styles.dim, className ?? ""]
    .filter(Boolean)
    .join(" ");

  return createPortal(
    <div
      className={overlayClass}
      style={{ zIndex }}
      data-testid="tour-spotlight"
      data-has-hole={rect ? "true" : "false"}
      role="presentation"
      onClick={onScrimClick}
    >
      {rect && (
        <div
          className={styles.hole}
          data-testid="tour-spotlight-hole"
          style={{
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
          }}
        />
      )}
    </div>,
    document.body,
  );
}
