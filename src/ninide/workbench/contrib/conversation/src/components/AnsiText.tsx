/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Fragment } from "react";
import { ansiStyleToCss, parseAnsi } from "../lib/ansi";

export function AnsiText({ text }: { text: string }): JSX.Element {
  const segments = parseAnsi(text);
   
  if (segments.length === 1 && Object.keys(segments[0].style).length === 0) {
    return <>{segments[0].text}</>;
  }
  return (
    <>
      {segments.map((seg, i) => {
        const css = ansiStyleToCss(seg.style);
        return Object.keys(css).length === 0 ? (
          <Fragment key={i}>{seg.text}</Fragment>
        ) : (
          <span key={i} style={css}>
            {seg.text}
          </span>
        );
      })}
    </>
  );
}
