 









import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale } from "@ninide/ui-locale/client";
import {
  normalizePreviewUrl,
  previewTitle,
  PREVIEW_SANDBOX,
} from "@/lib/platform/browser-preview";
import { invoke } from "@/lib/platform/electron-api";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  RefreshCwIcon,
  OpenExternalIcon,
} from "@ninide/ui-primitives/icons";

interface BrowserPreviewProps {
   
  url: string;
   
  onUrlChange?: (url: string) => void;
}

export function BrowserPreview({ url, onUrlChange }: BrowserPreviewProps) {
  const locale = useLocale();
  const t = useCallback((key: string) => locale.t(key), [locale]);
  const initialSafe = normalizePreviewUrl(url);
  const [input, setInput] = useState(url);
   
  const [history, setHistory] = useState<string[]>(initialSafe ? [initialSafe] : []);
  const [cursor, setCursor] = useState(initialSafe ? 0 : -1);
   
  const [reloadKey, setReloadKey] = useState(0);

   
  const current = cursor >= 0 ? history[cursor] ?? "" : "";

   
  useEffect(() => {
    const safe = normalizePreviewUrl(url);
    if (safe && safe !== current) {
      pushHistory(safe);
      setInput(safe);
    } else if (!safe) {
       
      setInput(url);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  const normalized = normalizePreviewUrl(input);

  const pushHistory = useCallback(
    (next: string) => {
      setHistory((prev) => {
         
        const base = prev.slice(0, cursor + 1);
         
        if (base.length > 0 && base[base.length - 1] === next) return base;
        const updated = [...base, next];
        setCursor(updated.length - 1);
        return updated;
      });
    },
    [cursor],
  );

  const navigate = useCallback(
    (target: string) => {
      const safe = normalizePreviewUrl(target);
      if (!safe) return;
      pushHistory(safe);
      setInput(safe);
      onUrlChange?.(safe);
    },
    [onUrlChange, pushHistory],
  );

  const handleGo = useCallback(() => {
    if (normalized) navigate(normalized);
  }, [normalized, navigate]);

  const goBack = useCallback(() => {
    setCursor((c) => {
      if (c <= 0) return c;
      const next = c - 1;
      const u = history[next];
      setInput(u);
      onUrlChange?.(u);
      return next;
    });
  }, [history, onUrlChange]);

  const goForward = useCallback(() => {
    setCursor((c) => {
      if (c >= history.length - 1) return c;
      const next = c + 1;
      const u = history[next];
      setInput(u);
      onUrlChange?.(u);
      return next;
    });
  }, [history, onUrlChange]);

  const refresh = useCallback(() => {
    setReloadKey((k) => k + 1);
  }, []);

  const openExternal = useCallback(() => {
    if (!current) return;
    invoke("open_url", { url: current }).catch(() => {
       
    });
  }, [current]);

  const canGoBack = cursor > 0;
  const canGoForward = cursor >= 0 && cursor < history.length - 1;

  const frameTitle = useMemo(
    () => (current ? previewTitle(current) : t("browserPreview.title")),
    [current, t],
  );

  return (
    <div className="browser-preview" role="region" aria-label={t("browserPreview.title")}>
      <div className="browser-preview__toolbar">
        <button
          type="button"
          className="browser-preview__nav-btn"
          onClick={goBack}
          disabled={!canGoBack}
          title={t("browserPreview.back")}
          aria-label={t("browserPreview.back")}
        >
          <ChevronLeftIcon size="sm" />
        </button>
        <button
          type="button"
          className="browser-preview__nav-btn"
          onClick={goForward}
          disabled={!canGoForward}
          title={t("browserPreview.forward")}
          aria-label={t("browserPreview.forward")}
        >
          <ChevronRightIcon size="sm" />
        </button>
        <button
          type="button"
          className="browser-preview__nav-btn"
          onClick={refresh}
          disabled={!current}
          title={t("browserPreview.refresh")}
          aria-label={t("browserPreview.refresh")}
        >
          <RefreshCwIcon size="sm" />
        </button>
        <input
          className="browser-preview__input"
          type="text"
          value={input}
          placeholder={t("browserPreview.placeholder")}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") handleGo();
          }}
          aria-label={t("browserPreview.urlLabel")}
        />
        <button
          type="button"
          className="browser-preview__go"
          onClick={handleGo}
          disabled={!normalized}
        >
          {t("browserPreview.go")}
        </button>
        <button
          type="button"
          className="browser-preview__nav-btn"
          onClick={openExternal}
          disabled={!current}
          title={t("browserPreview.openExternal")}
          aria-label={t("browserPreview.openExternal")}
        >
          <OpenExternalIcon size="sm" />
        </button>
      </div>
      {current ? (
        <iframe
          key={reloadKey}
          className="browser-preview__frame"
          src={current}
          title={frameTitle}
          sandbox={PREVIEW_SANDBOX}
          referrerPolicy="no-referrer"
        />
      ) : (
        <div className="browser-preview__empty">
          {input.trim()
            ? t("browserPreview.invalidUrl")
            : t("browserPreview.emptyHint")}
        </div>
      )}
    </div>
  );
}
