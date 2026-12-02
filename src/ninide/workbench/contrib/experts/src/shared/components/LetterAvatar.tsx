/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";

const PALETTE = [
  "#6366f1", "#8b5cf6", "#ec4899", "#f97316", "#14b8a6",
  "#3b82f6", "#10b981", "#f43f5e", "#06b6d4", "#a855f7",
];

function hashColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

function initial(name: string): string {
  const t = (name || "").trim();
  if (!t) return "?";
   
  return Array.from(t)[0]!.toUpperCase();
}

interface LetterAvatarProps {
   
  name: string;
   
  src?: string;
   
  size?: number;
   
  color?: string;
  shape?: "circle" | "square";
  className?: string;
}

export function LetterAvatar({
  name, src, size = 40, color, shape = "circle", className,
}: LetterAvatarProps) {
  const [failed, setFailed] = useState(false);
  const bg = color || hashColor(name || "x");
  const showImg = !!src && !failed;
  const radius = shape === "circle" ? "50%" : Math.round(size * 0.28);

  const style: React.CSSProperties = {
    width: size,
    height: size,
    borderRadius: radius,
    background: showImg ? "var(--wb-bg-tertiary)" : bg,
    color: "#fff",
    fontSize: Math.round(size * 0.42),
    flex: "0 0 auto",
  };

  return (
    <span className={`um-avatar${className ? ` ${className}` : ""}`} style={style}
      aria-label={name} role="img">
      {showImg ? (
        <img src={src} alt="" loading="lazy"
          onError={() => setFailed(true)}
          style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: "inherit" }} />
      ) : (
        <span style={{ fontWeight: 600, lineHeight: 1 }}>{initial(name)}</span>
      )}
    </span>
  );
}
