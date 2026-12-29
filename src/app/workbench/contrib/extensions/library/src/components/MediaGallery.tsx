/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useState } from "react";
import { ImageIcon, Trash2, Video, X } from "lucide-react";
import { localize } from "@app/nls";
import { confirm } from "@app/platform/electronApi";
import { Skeleton, SkeletonCardGrid, WorkbenchWatermark } from "@app/primitives";
import {
  libraryMediaList,
  libraryMediaRead,
  libraryMediaRemove,
  type LibraryMediaItem,
} from "@app/contract/ninsorAgentClient";
import styles from "../styles/LibraryPage.module.css";

type MediaFilter = "all" | "upload" | "generated";

const FILTERS: ReadonlyArray<{ id: MediaFilter; label: string }> = [
  { id: "all", label: localize("library.media.filterAll", "All") },
  { id: "upload", label: localize("library.media.filterUploaded", "Uploaded") },
  { id: "generated", label: localize("library.media.filterGenerated", "Generated") },
];

function toDataUrl(item: LibraryMediaItem, data: string): string {
  return `data:${item.mediaType};base64,${data}`;
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function useMediaData(id: string): { url: string; loading: boolean } {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    setUrl("");
    setLoading(true);
    libraryMediaRead(id)
      .then((res) => {
        if (!cancelled) setUrl(toDataUrl(res.item, res.data));
      })
      .catch(() => {
        if (!cancelled) setUrl("");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);
  return { url, loading };
}

function MediaTile({
  item,
  onOpen,
}: {
  item: LibraryMediaItem;
  onOpen: (item: LibraryMediaItem) => void;
}) {
  const { url, loading } = useMediaData(item.id);
  const label = item.name
    || (item.kind === "video"
      ? localize("library.media.video", "Video")
      : localize("library.media.image", "Image"));
  return (
    <button
      type="button"
      className={styles.mediaTile}
      onClick={() => onOpen(item)}
      title={label}
      aria-label={label}
      data-testid={`library-media-${item.id}`}
      data-media-source={item.source}
    >
      {url ? (
        item.kind === "video" ? (
          <video className={styles.tileMedia} src={url} muted preload="metadata" />
        ) : (
          <img className={styles.tileMedia} src={url} alt={label} loading="lazy" />
        )
      ) : loading ? (
        <span className={styles.tileFallback} aria-hidden="true">
          <Skeleton width="100%" height="100%" borderRadius={0} containerClassName={styles.fillSkeletonContainer} />
        </span>
      ) : (
        <span className={styles.tileFallback} aria-hidden="true">
          {item.kind === "video" ? <Video size={22} /> : <ImageIcon size={22} />}
        </span>
      )}
      <span className={styles.mediaBadge}>
        {item.source === "generated"
          ? localize("library.media.badgeGenerated", "Generated")
          : localize("library.media.badgeUploaded", "Uploaded")}
      </span>
    </button>
  );
}

function MediaViewer({
  item,
  onClose,
  onDelete,
}: {
  item: LibraryMediaItem;
  onClose: () => void;
  onDelete: () => void;
}) {
  const { url, loading } = useMediaData(item.id);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);
  const label = item.name
    || (item.kind === "video"
      ? localize("library.media.video", "Video")
      : localize("library.media.image", "Image"));
  return (
    <div
      className={styles.viewer}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      data-testid="library-media-viewer"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={styles.viewerPanel}>
        {url ? (
          item.kind === "video" ? (
            <video className={styles.viewerMedia} src={url} controls autoPlay />
          ) : (
            <img className={styles.viewerMedia} src={url} alt={label} />
          )
        ) : loading ? (
          <span className={styles.viewerFallback} aria-hidden="true">
            <Skeleton width="100%" height="100%" borderRadius={0} containerClassName={styles.fillSkeletonContainer} />
          </span>
        ) : (
          <span className={styles.viewerFallback} aria-hidden="true">
            {item.kind === "video" ? <Video size={28} /> : <ImageIcon size={28} />}
          </span>
        )}
        <div className={styles.viewerMeta}>
          <div className={styles.viewerInfo}>
            <span className={styles.viewerName} title={label}>{label}</span>
            <span className={styles.viewerSub}>
              {item.source === "generated"
                ? localize("library.media.badgeGenerated", "Generated")
                : localize("library.media.badgeUploaded", "Uploaded")}
              {" · "}
              {formatDate(item.createdAt)}
            </span>
          </div>
          <div className={styles.viewerActions}>
            <button type="button" className={styles.viewerBtn} onClick={onDelete} title="Delete">
              <Trash2 size={14} aria-hidden="true" />
              {localize("library.media.delete", "Delete")}
            </button>
            <button type="button" className={styles.viewerBtn} onClick={onClose} title="Close">
              <X size={14} aria-hidden="true" />
              {localize("library.media.close", "Close")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export interface MediaGalleryProps {
  query: string;
  onToast?: (message: string) => void;
}

export function MediaGallery({ query, onToast }: MediaGalleryProps) {
  const [items, setItems] = useState<LibraryMediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<MediaFilter>("all");
  const [selected, setSelected] = useState<LibraryMediaItem | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await libraryMediaList();
      setItems(list);
    } catch (err) {
      onToast?.(`Failed to load library media: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter !== "all" && item.source !== filter) return false;
      if (!needle) return true;
      return (item.name ?? item.mediaType).toLowerCase().includes(needle);
    });
  }, [filter, items, query]);

  const handleDelete = useCallback(async () => {
    if (!selected) return;
    const ok = await confirm(localize("library.media.deleteConfirm", "Delete this media from the library?"), { tone: "danger" }).catch(() => false);
    if (!ok) return;
    try {
      await libraryMediaRemove(selected.id);
      setSelected(null);
      await load();
    } catch (err) {
      onToast?.(`Failed to delete media: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [load, onToast, selected]);

  return (
    <div className={styles.gallery} data-testid="library-media-gallery">
      <div className={styles.filterRow} role="group" aria-label="Filter media">
        {FILTERS.map((entry) => {
          const active = filter === entry.id;
          return (
            <button
              key={entry.id}
              type="button"
              className={active ? `${styles.filterChip} ${styles.filterChipActive}` : styles.filterChip}
              aria-pressed={active}
              onClick={() => setFilter(entry.id)}
              data-testid={`library-media-filter-${entry.id}`}
            >
              {entry.label}
            </button>
          );
        })}
      </div>
      {loading ? (
        <SkeletonCardGrid
          variant="media"
          columns="masonry"
          count={6}
          label={localize("library.media.loading", "Loading library...")}
        />
      ) : filtered.length === 0 ? (
        <div className={styles.empty}>
          <WorkbenchWatermark
            surface="panel"
            compact
            subtitle={
              items.length === 0
                ? localize("library.media.empty", "No images yet. Images you upload in chat and images the model creates will appear here.")
                : localize("library.media.noMatch", "No media matches your search.")
            }
          />
        </div>
      ) : (
        <div className={styles.mediaGrid}>
          {filtered.map((item) => (
            <MediaTile key={item.id} item={item} onOpen={setSelected} />
          ))}
        </div>
      )}
      {selected && (
        <MediaViewer item={selected} onClose={() => setSelected(null)} onDelete={() => void handleDelete()} />
      )}
    </div>
  );
}
