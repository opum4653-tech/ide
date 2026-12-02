/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import { connectorsIcon } from "@ninide/ui-contract/pi-client";
import { LetterAvatar } from "./LetterAvatar";

const cache = new Map<string, string>();
 
const inflight = new Map<string, Promise<string>>();

function loadIcon(path: string, root?: string): Promise<string> {
  const key = `${root ?? ""}\0${path}`;
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  let p = inflight.get(key);
  if (!p) {
    p = connectorsIcon(path, root)
      .then((url) => {
        if (url) cache.set(key, url);
        return url;
      })
      .catch(() => "")
      .finally(() => {
        inflight.delete(key);
      });
    inflight.set(key, p);
  }
  return p;
}

interface ConnectorIconProps {
   
  local?: string;
   
  name: string;
  size?: number;
  shape?: "circle" | "square";
  className?: string;
  root?: string;
}

export function ConnectorIcon({
  local, name, size = 36, shape = "square", className, root,
}: ConnectorIconProps) {
  const [src, setSrc] = useState<string | undefined>(() =>
    local ? cache.get(`${root ?? ""}\0${local}`) : undefined,
  );
  const wrapRef = useRef<HTMLSpanElement>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    startedRef.current = false;
    if (!local) {
      setSrc(undefined);
      return;
    }
    const hit = cache.get(`${root ?? ""}\0${local}`);
    if (hit) {
      setSrc(hit);
      return;
    }
    setSrc(undefined);
    const start = () => {
      if (startedRef.current) return;
      startedRef.current = true;
      loadIcon(local, root).then((u) => setSrc(u || undefined));
    };
    const el = wrapRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      start();
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            start();
            io.disconnect();
          }
        }
      },
      { rootMargin: "300px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [local, root]);

  return (
    <span ref={wrapRef} className="um-thumb-wrap"
      style={{ width: size, height: size, display: "inline-flex" }}>
      <LetterAvatar name={name} src={src} size={size} shape={shape} className={className} />
    </span>
  );
}
