 











import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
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
} from "./viewer-icons";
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
  const rootRef = useRef<HTMLDivElement>(null);

  const closeMenu = useCallback(() => setMenuOpen(false), []);

   
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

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
      ref={rootRef}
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
        <ToolButton
          label="更多操作"
          onClick={(onMore || hasMoreMenu) ? handleMore : undefined}
          active={hasMoreMenu ? menuOpen : undefined}
        >
          <MoreDotsIcon size="sm" />
        </ToolButton>
        {menuOpen && hasMoreMenu ? (
          <div
            className={cx(styles.menu, "ninide-dropdown")}
            role="menu"
            aria-label="更多操作"
            data-placement="bottom"
            data-ready="true"
          >
            {moreItems?.map((item) => (
              <div key={item.id} className={styles.menuRow}>
                {item.separatorBefore ? <div className={styles.menuSep} /> : null}
                <button
                  type="button"
                  role="menuitem"
                  className={cx(styles.menuItem, item.danger && styles.menuItemDanger)}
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
          </div>
        ) : null}
      </div>
    </div>
  );
}
