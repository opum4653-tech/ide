/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DomScrollableElement } from "monaco-editor/esm/vs/base/browser/ui/scrollbar/scrollableElement";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

interface ScrollableMenuProps {
  maxHeight?: number;
  depsKey?: unknown;
  children: ReactNode;
}

/** Official VS Code DomScrollableElement container with 6px floating overlay scrollbar for tall dropdown menus. */
export function ScrollableMenu({ maxHeight = 320, depsKey, children }: ScrollableMenuProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const scrollableRef = useRef<DomScrollableElement | null>(null);
  const [listElement, setListElement] = useState<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const list = document.createElement("div");
    list.className = "ninide-dropdown__scroll-list";
    list.setAttribute("role", "presentation");
    list.style.maxHeight = `${maxHeight}px`;

    const scrollable = new DomScrollableElement(list, {
      horizontal: 0,
      verticalScrollbarSize: 6,
      verticalSliderSize: 6,
      useShadows: false,
    });
    const scrollableNode = scrollable.getDomNode();
    scrollableNode.classList.add("ninide-dropdown__scrollable");
    host.appendChild(scrollableNode);
    scrollableRef.current = scrollable;
    setListElement(list);

    return () => {
      scrollableRef.current = null;
      scrollable.dispose();
      host.replaceChildren();
    };
  }, []);

  useLayoutEffect(() => {
    const scrollable = scrollableRef.current;
    if (!scrollable || !listElement) return;
    listElement.style.maxHeight = `${maxHeight}px`;
    scrollable.scanDomNode();
    const rafId = requestAnimationFrame(() => scrollable.scanDomNode());
    return () => cancelAnimationFrame(rafId);
  }, [listElement, maxHeight, depsKey]);

  return (
    <>
      <div ref={hostRef} className="ninide-dropdown__scroll-host" />
      {listElement && createPortal(children, listElement)}
    </>
  );
}
