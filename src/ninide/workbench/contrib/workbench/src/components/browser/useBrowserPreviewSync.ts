/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, type RefObject } from "react";
import { listen } from "@ninide/platform/electron-api";
import {
  browserRpc,
  type BrowserInspectedElement,
  type BrowserProfileKind,
  type BrowserStateSnapshot,
  type BrowserTabState,
  type BrowserTelemetryBundle,
} from "../../controller/browserController";
import type { BrowserDrawerTab } from "./BrowserAddressBar";

function hasBlockingDomOverlay(): boolean {
  return Boolean(
    document.querySelector('[role="dialog"], [role="alertdialog"], .ninide-dropdown, .global-context-menu'),
  );
}

export function useBrowserPreviewSync(params: {
  url: string;
  activeTab: BrowserTabState | null;
  snapshot: BrowserStateSnapshot | null;
  drawerTab: BrowserDrawerTab;
  viewportRef: RefObject<HTMLDivElement>;
  findInputRef: RefObject<HTMLInputElement>;
  onUrlChange?: (url: string) => void;
  setSnapshot: (s: BrowserStateSnapshot) => void;
  setInput: (val: string) => void;
  setDrawerTab: (tab: BrowserDrawerTab) => void;
  setFindOpen: (open: boolean) => void;
  setInspectedElement: (el: BrowserInspectedElement) => void;
  setTelemetry: (t: BrowserTelemetryBundle) => void;
  setOverlayBackdrop: (backdrop: string | null) => void;
}) {
  const {
    url, activeTab, snapshot, drawerTab, viewportRef, findInputRef, onUrlChange,
    setSnapshot, setInput, setDrawerTab, setFindOpen, setInspectedElement, setTelemetry, setOverlayBackdrop,
  } = params;
  const appliedPropUrlRef = useRef("");
  const overlayHiddenRef = useRef(false);
  const autoTabInitRef = useRef(false);

  useEffect(() => {
    let disposed = false;
    void browserRpc.getState().then((s) => {
      if (disposed) return;
      setSnapshot(s);
      const act = s.tabs.find((t) => t.tabId === s.activeTabId);
      if (act) setInput(act.url === "about:blank" ? "" : act.url);
    }).catch(() => {});

    let unlistenState: (() => void) | undefined;
    let unlistenCtx: (() => void) | undefined;
    let unlistenInspect: (() => void) | undefined;
    void listen<BrowserStateSnapshot>("browser://state", (ev) => {
      if (disposed || !ev.payload) return;
      setSnapshot(ev.payload);
      const act = ev.payload.tabs.find((t) => t.tabId === ev.payload.activeTabId);
      if (act) {
        setInput(act.url === "about:blank" ? "" : act.url);
        if (act.url !== "about:blank") onUrlChange?.(act.url);
      }
    }).then((fn) => {
      if (disposed) fn();
      else unlistenState = fn;
    });

    void listen<{ type?: string }>("browser://context-action", (ev) => {
      if (disposed || !ev.payload) return;
      if (ev.payload.type === "openConsole") setDrawerTab("console");
      else if (ev.payload.type === "toggleFind") {
        setFindOpen(true);
        requestAnimationFrame(() => {
          findInputRef.current?.focus();
          findInputRef.current?.select();
        });
      }
    }).then((fn) => {
      if (disposed) fn();
      else unlistenCtx = fn;
    });

    void listen<{ detail?: BrowserInspectedElement; openDrawer?: boolean }>("browser://element-inspected", (ev) => {
      if (disposed || !ev.payload?.detail) return;
      setInspectedElement(ev.payload.detail);
      if (ev.payload.openDrawer) setDrawerTab("elements");
    }).then((fn) => {
      if (disposed) fn();
      else unlistenInspect = fn;
    });

    return () => {
      disposed = true;
      unlistenState?.();
      unlistenCtx?.();
      unlistenInspect?.();
      void browserRpc.setBounds({ x: 0, y: 0, width: 0, height: 0 }, false).catch(() => {});
    };
  }, [findInputRef, onUrlChange, setDrawerTab, setFindOpen, setInput, setInspectedElement, setSnapshot]);

  useEffect(() => {
    const clean = url.trim();
    if (!clean || clean === appliedPropUrlRef.current || activeTab?.url === clean) return;
    appliedPropUrlRef.current = clean;
    setInput(clean);
    void browserRpc.navigate(clean).catch(() => {});
  }, [url, activeTab?.url, setInput]);

  useEffect(() => {
    if (!snapshot || autoTabInitRef.current) return;
    if (snapshot.tabs.length === 0 && !snapshot.agent.active) {
      autoTabInitRef.current = true;
      const defaultProf: BrowserProfileKind = snapshot.settings.defaultProfile === "ephemeral" ? "ephemeral" : "user";
      void browserRpc.newTab({ url: url.trim() || "about:blank", profile: defaultProf, activate: true }).catch(() => {});
    }
  }, [snapshot, url]);

  const syncBounds = useCallback(() => {
    const el = viewportRef.current;
    if (!el || !activeTab || activeTab.crashed || activeTab.errorMessage || snapshot?.detached) {
      void browserRpc.setBounds({ x: 0, y: 0, width: 0, height: 0 }, false).catch(() => {});
      return;
    }
    const r = el.getBoundingClientRect();
    const visible = r.width >= 20 && r.height >= 20 && !hasBlockingDomOverlay();
    void browserRpc.setBounds({ x: r.left, y: r.top, width: r.width, height: r.height }, visible).catch(() => {});
  }, [activeTab, snapshot?.detached, viewportRef]);

  useEffect(() => {
    syncBounds();
    const el = viewportRef.current;
    const ro = el ? new ResizeObserver(syncBounds) : null;
    if (el && ro) ro.observe(el);
    window.addEventListener("resize", syncBounds);

    let disposed = false;
    const syncOverlay = () => {
      const blocking = hasBlockingDomOverlay();
      if (blocking === overlayHiddenRef.current) return;
      overlayHiddenRef.current = blocking;
      if (!blocking) {
        setOverlayBackdrop(null);
        void browserRpc.setOverlayHidden(false).catch(() => {});
        return;
      }
      void browserRpc
        .setOverlayHidden(true)
        .then((res) => {
          if (!disposed && overlayHiddenRef.current && res?.backdropDataUrl) {
            setOverlayBackdrop(res.backdropDataUrl);
          }
        })
        .catch(() => {});
    };

    syncOverlay();
    const mo = new MutationObserver(syncOverlay);
    mo.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "style", "hidden", "aria-hidden", "data-state"],
    });

    return () => {
      disposed = true;
      overlayHiddenRef.current = false;
      setOverlayBackdrop(null);
      void browserRpc.setOverlayHidden(false).catch(() => {});
      ro?.disconnect();
      mo.disconnect();
      window.removeEventListener("resize", syncBounds);
    };
  }, [setOverlayBackdrop, syncBounds, viewportRef]);

  useEffect(() => {
    const tid = activeTab?.tabId;
    if (!tid) return;
    void browserRpc.getTelemetry(tid).then(setTelemetry).catch(() => {});
  }, [activeTab?.tabId, activeTab?.updatedAt, drawerTab, setTelemetry]);
}
