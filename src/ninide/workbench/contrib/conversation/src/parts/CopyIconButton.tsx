/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useState, type ReactNode } from "react";
import Copy from "lucide-react/dist/esm/icons/copy";
import Check from "lucide-react/dist/esm/icons/check";
import { TooltipButton } from "../components/TooltipButton";

export function CopyIconButton({
  tooltip,
  copiedTooltip,
  onCopy,
  idleIcon,
  copiedIcon,
}: {
  tooltip: string;
  copiedTooltip: string;
  onCopy: () => void;
  idleIcon?: ReactNode;
  copiedIcon?: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const handle = useCallback(() => {
    onCopy();
    setCopied(true);
    const t = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(t);
  }, [onCopy]);
  const Icon = copied
    ? (copiedIcon ?? <Check size={14} strokeWidth={2} />)
    : (idleIcon ?? <Copy size={14} strokeWidth={1.75} />);
  return (
    <TooltipButton
      className="msg__action-btn"
      tooltip={copied ? copiedTooltip : tooltip}
      onClick={handle}
      aria-label={copied ? copiedTooltip : tooltip}
    >
      {Icon}
    </TooltipButton>
  );
}
