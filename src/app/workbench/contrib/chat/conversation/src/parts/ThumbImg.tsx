/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import { LRUCache } from "lru-cache";
import { expertsThumbnail } from "@app/contract/ninsorAgentClient";
import { LetterAvatar } from "./LetterAvatar";

const cache = new LRUCache<string, string>({ max: 256 });

const inflight = new Map<string, Promise<string>>();

function cached(path: string): string | undefined {
  return cache.get(path);
}

function loadThumb(path: string, root?: string): Promise<string> {
  const key = `${root ?? ""}\0${path}`;
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  let p = inflight.get(key);
  if (!p) {
      p = expertsThumbnail(path, root)
      .then((b64) => {
        const url = b64
          ? (b64.startsWith("data:image/") ? b64 : `data:image/jpeg;base64,${b64}`)
          : "";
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

interface ThumbImgProps {
   
  local?: string;
   
  url?: string;
  name: string;
  size?: number;
  shape?: "circle" | "square";
  color?: string;
  className?: string;
  root?: string;
}

export function ThumbImg({
  local, url, name, size = 40, shape = "square", color, className, root,
}: ThumbImgProps) {
  const [src, setSrc] = useState<string | undefined>(() =>
    local ? cached(`${root ?? ""}\0${local}`) : url,
  );
  const wrapRef = useRef<HTMLSpanElement>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    startedRef.current = false;
    if (!local) {
      setSrc(url);
      return;
    }
    const hit = cached(`${root ?? ""}\0${local}`);
    if (hit) {
      setSrc(hit);
      return;
    }
    setSrc(undefined);  
    const start = () => {
      if (startedRef.current) return;
      startedRef.current = true;
      loadThumb(local, root).then((u) => setSrc(u || url));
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
  }, [local, url, root]);

  return (
    <span ref={wrapRef} className="um-thumb-wrap"
      style={{ width: size, height: size, display: "inline-flex" }}>
      <LetterAvatar name={name} src={src} size={size} shape={shape}
        color={color} className={className} />
    </span>
  );
}
