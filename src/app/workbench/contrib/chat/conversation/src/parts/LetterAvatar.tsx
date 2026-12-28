/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const PALETTE = [
  "var(--wb-brand)",
  "var(--wb-accent)",
  "var(--wb-status-info)",
  "var(--wb-status-success)",
  "var(--wb-status-warning)",
];

function hashName(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) {
    h = (h * 31 + name.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export function LetterAvatar({
  name,
  src,
  size = 40,
  shape = "square",
  color,
  className,
}: {
  name: string;
  src?: string;
  size?: number;
  shape?: "circle" | "square";
  color?: string;
  className?: string;
}) {
  if (src) {
    return (
      <img
        src={src}
        alt={name}
        className={className}
        style={{
          width: size,
          height: size,
          borderRadius: shape === "circle" ? "50%" : 8,
          objectFit: "cover",
          flexShrink: 0,
        }}
      />
    );
  }
  const ch = (name.trim()[0] ?? "?").toUpperCase();
  const bg = color || PALETTE[hashName(name) % PALETTE.length];
  return (
    <span
      className={className}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: size,
        height: size,
        borderRadius: shape === "circle" ? "50%" : 8,
        background: bg,
        color: "var(--wb-text-on-primary)",
        fontWeight: 600,
        fontSize: Math.max(10, Math.round(size * 0.45)),
        flexShrink: 0,
      }}
      aria-hidden="true"
    >
      {ch}
    </span>
  );
}
