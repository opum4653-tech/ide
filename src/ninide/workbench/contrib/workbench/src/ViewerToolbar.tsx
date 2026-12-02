/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  useCallback,
  useState,
  type ReactNode,
} from "react";
import { DropdownMenu, DropdownMenuDivider } from "@ninide/ui-primitives";
import {
  DownloadIcon,
  MoreDotsIcon,
  OpenExternalIcon,
  RefreshCwIcon,
} from "@ninide/ui-primitives/icons";
import { cx } from "./cx";
import {
  CopyIcon,
  FitWidthIcon,
  SplitViewIcon,
  WrapTextIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "./viewerIcons";
import styles from "./ViewerToolbar.module.css";

export interface ViewerToolbarMenuItem {
  id: string;
  label: string;
   
  onSelect?: () => void;
  danger?: boolean;
   
  shortcut?: string;
   
  separatorBefore?: boolean;
}

export interface ViewerToolbarProps {
   
  onRefresh?: () => void;
   
  refreshBusy?: boolean;
   
  onOpenExternal?: () => void;
   
  onCopy?: () => void;
   
  onDownload?: () => void;
   
  wordWrap?: boolean;
  onToggleWordWrap?: () => void;
  onZoomOut?: () => void;
   
  zoom?: number;
  onZoomIn?: () => void;
   
  onResetZoom?: () => void;
  minZoom?: number;
  maxZoom?: number;
  onSplit?: () => void;
   
  splitActive?: boolean;

  onMore?: () => void;
  moreItems?: ViewerToolbarMenuItem[];
   
  leading?: ReactNode;
  className?: string;
}

interface ToolButtonProps {
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  active?: boolean;
  busy?: boolean;
  children: ReactNode;
}

function ToolButton({ label, onClick, disabled, active, busy, children }: ToolButtonProps) {
  const isDisabled = disabled || !onClick;
  return (
    <button
      type="button"
      className={styles.button}
      aria-label={label}
      title={label}
      aria-pressed={active === undefined ? undefined : active}
      aria-busy={busy ? true : undefined}
      disabled={isDisabled}
      onClick={onClick}
    >
      <span className={cx(styles.icon, busy && styles.iconBusy)}>{children}</span>
    </button>
  );
}

export function ViewerToolbar({
  onRefresh,
  refreshBusy,
  onOpenExternal,
  onCopy,
  onDownload,
  wordWrap,
  onToggleWordWrap,
  onZoomOut,
  zoom = 1,
  onZoomIn,
  onResetZoom,
  minZoom = 0.25,
  maxZoom = 4,
  onSplit,
  splitActive,
  onMore,
  moreItems,
  leading,
  className,
}: ViewerToolbarProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  const closeMenu = useCallback(() => setMenuOpen(false), []);

  const hasMoreMenu = Boolean(moreItems && moreItems.length > 0);
  const zoomPercent = `${Math.round(zoom * 100)}%`;

  const handleMore = useCallback(() => {
    if (hasMoreMenu) {
      setMenuOpen((open) => !open);
      return;
    }
    onMore?.();
  }, [hasMoreMenu, onMore]);

  return (
    <div
      className={cx("viewer-toolbar", styles.root, className)}
      role="toolbar"
      aria-label="查看器工具"
    >
      {leading ? <div className={styles.leading}>{leading}</div> : null}

      <div className={styles.group}>
        <ToolButton label="重新加载" onClick={onRefresh} busy={refreshBusy}>
          <RefreshCwIcon size="sm" />
        </ToolButton>
        <ToolButton label="用默认应用打开" onClick={onOpenExternal}>
          <OpenExternalIcon size="sm" />
        </ToolButton>
        <ToolButton label="复制内容" onClick={onCopy}>
          <CopyIcon className={styles.svgIcon} />
        </ToolButton>
        <ToolButton label="下载" onClick={onDownload}>
          <DownloadIcon size="sm" />
        </ToolButton>
      </div>

      <span className={styles.separator} aria-hidden="true" />

      <div className={styles.group}>
        <ToolButton
          label="自动换行"
          onClick={onToggleWordWrap}
          active={wordWrap === undefined ? undefined : Boolean(wordWrap)}
        >
          <WrapTextIcon className={styles.svgIcon} />
        </ToolButton>
        <ToolButton
          label="缩小"
          onClick={onZoomOut}
          disabled={zoom <= minZoom}
        >
          <ZoomOutIcon className={styles.svgIcon} />
        </ToolButton>
        <button
          type="button"
          className={cx(styles.button, styles.zoomLevel)}
          aria-label={`缩放级别 ${zoomPercent}`}
          title={`当前缩放 ${zoomPercent}(点击恢复 100%)`}
          disabled={!onResetZoom}
          onClick={onResetZoom}
        >
          {zoomPercent}
        </button>
        <ToolButton label="放大" onClick={onZoomIn} disabled={zoom >= maxZoom}>
          <ZoomInIcon className={styles.svgIcon} />
        </ToolButton>
        <ToolButton label="适合宽度" onClick={onResetZoom}>
          <FitWidthIcon className={styles.svgIcon} />
        </ToolButton>
      </div>

      <span className={styles.separator} aria-hidden="true" />

      <div className={styles.group}>
        <ToolButton
          label="分屏查看"
          onClick={onSplit}
          active={splitActive === undefined ? undefined : Boolean(splitActive)}
        >
          <SplitViewIcon className={styles.svgIcon} />
        </ToolButton>
        {hasMoreMenu ? (
          <DropdownMenu
            open={menuOpen}
            onOpenChange={setMenuOpen}
            onClose={closeMenu}
            preferredPosition="below"
            align="right"
            role="menu"
            ariaLabel="更多操作"
            className={styles.menu}
            trigger={
              <button
                type="button"
                className={styles.button}
                aria-label="更多操作"
                title="更多操作"
                aria-pressed={menuOpen}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
              >
                <span className={styles.icon}>
                  <MoreDotsIcon size="sm" />
                </span>
              </button>
            }
          >
            {moreItems?.map((item) => (
              <div key={item.id} className={styles.menuRow}>
                {item.separatorBefore ? <DropdownMenuDivider /> : null}
                <button
                  type="button"
                  role="menuitem"
                  className={cx("ninide-dropdown__item", styles.menuItem, item.danger && styles.menuItemDanger)}
                  disabled={!item.onSelect}
                  onClick={() => {
                    item.onSelect?.();
                    closeMenu();
                  }}
                >
                  <span className={styles.menuLabel}>{item.label}</span>
                  {item.shortcut ? (
                    <kbd className={styles.menuShortcut}>{item.shortcut}</kbd>
                  ) : null}
                </button>
              </div>
            ))}
          </DropdownMenu>
        ) : (
          <ToolButton
            label="更多操作"
            onClick={onMore ? handleMore : undefined}
          >
            <MoreDotsIcon size="sm" />
          </ToolButton>
        )}
      </div>
    </div>
  );
}
