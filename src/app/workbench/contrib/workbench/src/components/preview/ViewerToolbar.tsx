/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  useCallback,
  useState,
  type ReactNode,
} from "react";
import { localize } from "@app/nls";
import { DropdownMenu, DropdownMenuDivider, RefreshButton } from "@app/primitives";
import {
  DownloadIcon,
  MoreDotsIcon,
  OpenExternalIcon,
} from "@app/primitives/icons";
import { cx } from "../../controller/cx";
import {
  CopyIcon,
  FitWidthIcon,
  SplitViewIcon,
  WrapTextIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "./viewerIcons";
import styles from "../../styles/ViewerToolbar.module.css";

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
      aria-label={localize("workbench.viewerToolbar.aria", "Viewer tools")}
    >
      {leading ? <div className={styles.leading}>{leading}</div> : null}

      <div className={styles.group}>
        <RefreshButton
          className={styles.button}
          aria-label={localize("workbench.viewerToolbar.reload", "Reload")}
          title={localize("workbench.viewerToolbar.reload", "Reload")}
          iconSize="sm"
          loading={refreshBusy}
          disabled={!onRefresh}
          onRefresh={onRefresh}
        />
        <ToolButton label={localize("workbench.viewerToolbar.openExternal", "Open in default app")} onClick={onOpenExternal}>
          <OpenExternalIcon size="sm" />
        </ToolButton>
        <ToolButton label={localize("workbench.viewerToolbar.copyContent", "Copy content")} onClick={onCopy}>
          <CopyIcon className={styles.svgIcon} />
        </ToolButton>
        <ToolButton label={localize("workbench.viewerToolbar.download", "Download")} onClick={onDownload}>
          <DownloadIcon size="sm" />
        </ToolButton>
      </div>

      <span className={styles.separator} aria-hidden="true" />

      <div className={styles.group}>
        <ToolButton
          label={localize("workbench.viewerToolbar.wordWrap", "Word wrap")}
          onClick={onToggleWordWrap}
          active={wordWrap === undefined ? undefined : Boolean(wordWrap)}
        >
          <WrapTextIcon className={styles.svgIcon} />
        </ToolButton>
        <ToolButton
          label={localize("workbench.viewerToolbar.zoomOut", "Zoom out")}
          onClick={onZoomOut}
          disabled={zoom <= minZoom}
        >
          <ZoomOutIcon className={styles.svgIcon} />
        </ToolButton>
        <button
          type="button"
          className={cx(styles.button, styles.zoomLevel)}
          aria-label={localize("workbench.viewerToolbar.zoomLevelAria", "Zoom level {0}", zoomPercent)}
          title={localize("workbench.viewerToolbar.zoomLevelTitle", "Current zoom {0} (click to reset to 100%)", zoomPercent)}
          disabled={!onResetZoom}
          onClick={onResetZoom}
        >
          {zoomPercent}
        </button>
        <ToolButton label={localize("workbench.viewerToolbar.zoomIn", "Zoom in")} onClick={onZoomIn} disabled={zoom >= maxZoom}>
          <ZoomInIcon className={styles.svgIcon} />
        </ToolButton>
        <ToolButton label={localize("workbench.viewerToolbar.fitWidth", "Fit width")} onClick={onResetZoom}>
          <FitWidthIcon className={styles.svgIcon} />
        </ToolButton>
      </div>

      <span className={styles.separator} aria-hidden="true" />

      <div className={styles.group}>
        <ToolButton
          label={localize("workbench.viewerToolbar.splitView", "Split view")}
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
            ariaLabel={localize("workbench.viewerToolbar.moreActions", "More actions")}
            className={styles.menu}
            trigger={
              <button
                type="button"
                className={styles.button}
                aria-label={localize("workbench.viewerToolbar.moreActions", "More actions")}
                title={localize("workbench.viewerToolbar.moreActions", "More actions")}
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
                  className={cx("app-dropdown__item", styles.menuItem, item.danger && styles.menuItemDanger)}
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
            label={localize("workbench.viewerToolbar.moreActions", "More actions")}
            onClick={onMore ? handleMore : undefined}
          >
            <MoreDotsIcon size="sm" />
          </ToolButton>
        )}
      </div>
    </div>
  );
}
