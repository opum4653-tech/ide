/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { SplitView } from "monaco-editor/esm/vs/base/browser/ui/splitview/splitview";
import { Event as MonacoEvent } from "monaco-editor/esm/vs/base/common/event";
import { ChatView } from "@app/conversation";
import { useSessionStore } from "@app/state/sessionStore";
import { useSessionsStore } from "@/stores/sessionsStore";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { TruncationBanner } from "@/components/TruncationBanner";
import { useSlotComponent } from "../app/slotBridge";
import { RoutePending } from "../app/RoutePending";
import type { AppShellRuntime } from "../app/types";
import { SplitPaneHeader } from "./SplitPaneHeader";
import {
  MAX_SPLIT_PANES,
  countSplitPanes,
  findPaneById,
  getSubtreeMinSize,
  getTreeStructureSignature,
  listSplitPanes,
  type SplitDirection,
  type SplitGroupNode,
  type SplitLeafNode,
  type SplitNode,
  useSplitPaneStore,
} from "./splitPaneController";

const HomePage = lazy(() =>
  import("@app/settings").then((m) => ({ default: m.HomePage })),
);

function ConversationSurface(props: React.ComponentProps<typeof ChatView>) {
  const Component = useSlotComponent("conversation", ChatView);
  return <Component {...props} />;
}

function HomeSurface(props: React.ComponentProps<typeof HomePage>) {
  const Component = useSlotComponent("home", HomePage);
  return <Component {...props} />;
}

function resolveSessionMeta(sessionId: string): { title: string; cwd?: string } {
  const state = useSessionsStore.getState();
  const match =
    state.independent.find((e) => e.sessionId === sessionId) ??
    Object.values(state.workspaceSessions)
      .flat()
      .find((e) => e.sessionId === sessionId);
  return {
    title: match?.title || "Agent",
    cwd: match?.cwd,
  };
}

function syncForegroundToSession(runtime: AppShellRuntime, sessionId: string | null) {
  if (!sessionId) {
    if (useSessionsStore.getState().currentSessionId !== null) {
      useSessionsStore.getState().setCurrent(null);
    }
    if (useSessionStore.getState().sessionId !== null) {
      useSessionStore.getState().setSession(null);
    }
    return;
  }

  const sessionState = useSessionStore.getState();
  if (useSessionsStore.getState().currentSessionId !== sessionId) {
    useSessionsStore.getState().setCurrent(sessionId);
  }
  if (sessionState.sessionId === sessionId) return;

  const slice = sessionState.sessionSlices[sessionId];
  const hasInMemory = (slice?.messages.length ?? 0) > 0 || sessionState.runningSessionIds.has(sessionId);
  if (hasInMemory) {
    sessionState.setSession(sessionId);
    return;
  }
  const { cwd } = resolveSessionMeta(sessionId);
  void runtime.handleSelectSession(sessionId, cwd);
}

function SplitLeafView({
  leaf,
  runtime,
  rightSidebarVisible,
  paneCount,
  activePaneId,
  isMaximized,
  onFocusPane,
  onSplitPane,
  onClosePane,
  onToggleMaximize,
}: {
  leaf: SplitLeafNode;
  runtime: AppShellRuntime;
  rightSidebarVisible: boolean;
  paneCount: number;
  activePaneId: string;
  isMaximized: boolean;
  onFocusPane: (paneId: string) => void;
  onSplitPane: (paneId: string, direction: SplitDirection) => void;
  onClosePane: (paneId: string) => void;
  onToggleMaximize: (paneId: string) => void;
}) {
  const runningSessionIds = useSessionStore((s) => s.runningSessionIds);
  const independent = useSessionsStore((s) => s.independent);
  const workspaceSessions = useSessionsStore((s) => s.workspaceSessions);

  const sessionMeta = useMemo(() => {
    if (!leaf.sessionId) return { title: "New Agent", cwd: undefined };
    const found =
      independent.find((e) => e.sessionId === leaf.sessionId) ??
      Object.values(workspaceSessions)
        .flat()
        .find((e) => e.sessionId === leaf.sessionId);
    return {
      title: found?.title || "Agent",
      cwd: found?.cwd,
    };
  }, [leaf.sessionId, independent, workspaceSessions]);

  const activeSessionId = leaf.sessionId;
  const isActive = activePaneId === leaf.paneId;
  const isRunning = activeSessionId ? runningSessionIds.has(activeSessionId) : false;
  const canSplit = paneCount < MAX_SPLIT_PANES;
  const canClose = paneCount > 1;
  const truncation = activeSessionId ? runtime.sessionEvents.truncations.get(activeSessionId) : undefined;

  return (
    <section
      className={
        "wb-split-pane" +
        (isActive ? " wb-split-pane--active" : "") +
        (paneCount > 1 ? " wb-split-pane--multi" : "")
      }
      tabIndex={-1}
      onFocusCapture={() => onFocusPane(leaf.paneId)}
      data-testid={`split-pane-${leaf.paneId}`}
      data-active={isActive ? "true" : "false"}
    >
      <SplitPaneHeader
        paneId={leaf.paneId}
        isActive={isActive}
        isRunning={isRunning}
        canSplit={canSplit}
        canClose={canClose}
        isMaximized={isMaximized}
        onSplit={(dir) => onSplitPane(leaf.paneId, dir)}
        onClose={() => onClosePane(leaf.paneId)}
        onToggleMaximize={() => onToggleMaximize(leaf.paneId)}
      />

      <div className="wb-split-pane__body">
        {activeSessionId ? (
          <ErrorBoundary compact title="An error occurred in conversation view">
            <div className="conversation-surface-wrap">
              {truncation && (
                <TruncationBanner
                  truncation={truncation}
                  onDismiss={runtime.sessionEvents.dismissTruncation}
                  onRestore={runtime.sessionEvents.restoreTruncation}
                />
              )}
              <ConversationSurface
                sessionId={activeSessionId}
                rightSidebarVisible={rightSidebarVisible}
                onSend={(text) => runtime.handleSendForSession(activeSessionId, text)}
                onSendContent={(content) => runtime.handleSendContentForSession(activeSessionId, content)}
                onCancel={() => runtime.handleCancelForSession(activeSessionId)}
                modelId={runtime.currentModelId}
                autoModelMode={runtime.autoModelMode}
                models={runtime.models}
                onModelChange={runtime.handleModelChange}
                onAutoModelModeChange={runtime.handleAutoModelModeChange}
                cwd={sessionMeta.cwd ?? runtime.selectedWorkspaceCwd ?? ""}
                workspaces={runtime.workspaces}
                onSelectWorkspace={runtime.handleSelectWorkspace}
                onRewound={runtime.handleRewound}
                onForked={runtime.handleForked}
                onOpenSession={runtime.handleSelectSession}
                onToast={runtime.showToast}
                onSelectExpert={runtime.handleStartWithExpert}
                onNavigateConnectors={() => runtime.setPlaceholderView("Discover")}
                onOpenSettings={() => runtime.openSettings()}
                extensionText={runtime.extensionText}
                extensionTextNonce={runtime.extensionTextNonce}
                extensionUi={runtime.extensionUiBySession[activeSessionId]}
              />
            </div>
          </ErrorBoundary>
        ) : (
          <ErrorBoundary compact title="An error occurred in home view">
            <Suspense fallback={<RoutePending label="Loading home" />}>
              <HomeSurface
                draftKey={leaf.draftKey}
                onSend={(text) => runtime.handleSendNewForPane(leaf.paneId, text)}
                onSendContent={(content) => {
                  const textPart = content.find((part) => part.type === "text");
                  return runtime.handleSendNewForPane(leaf.paneId, textPart?.text ?? "", content);
                }}
                onToast={runtime.showToast}
                streaming={false}
                apiReady={runtime.apiReady}
                onOpenSettings={() => runtime.openSettings()}
                onPlaceholder={runtime.handlePlaceholder}
                modelId={runtime.currentModelId}
                autoModelMode={runtime.autoModelMode}
                models={runtime.models}
                onModelChange={runtime.handleModelChange}
                onAutoModelModeChange={runtime.handleAutoModelModeChange}
                cwd={runtime.selectedWorkspaceCwd ?? ""}
                workspaces={runtime.workspaces}
                onSelectWorkspace={runtime.handleSelectWorkspace}
                onSelectExpert={runtime.handleStartWithExpert}
                onNavigateConnectors={() => runtime.setPlaceholderView("Discover")}
              />
            </Suspense>
          </ErrorBoundary>
        )}
      </div>
    </section>
  );
}

function nodeKey(node: SplitNode): string {
  return node.kind === "leaf" ? node.paneId : node.id;
}

function SplitGroupView({
  group,
  width,
  height,
  runtime,
  rightSidebarVisible,
  paneCount,
  activePaneId,
  maximizedPaneId,
  onFocusPane,
  onSplitPane,
  onClosePane,
  onToggleMaximize,
}: {
  group: SplitGroupNode;
  width: number;
  height: number;
  runtime: AppShellRuntime;
  rightSidebarVisible: boolean;
  paneCount: number;
  activePaneId: string;
  maximizedPaneId: string | null;
  onFocusPane: (paneId: string) => void;
  onSplitPane: (paneId: string, direction: SplitDirection) => void;
  onClosePane: (paneId: string) => void;
  onToggleMaximize: (paneId: string) => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const splitViewRef = useRef<SplitView | null>(null);
  const childElementsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const latestSizeRef = useRef({ width, height });
  latestSizeRef.current = { width, height };
  const [childSizes, setChildSizes] = useState<Record<string, number>>({});

  const getChildElement = useCallback((key: string): HTMLDivElement => {
    let el = childElementsRef.current.get(key);
    if (!el) {
      el = document.createElement("div");
      el.style.width = "100%";
      el.style.height = "100%";
      el.style.overflow = "hidden";
      childElementsRef.current.set(key, el);
    }
    return el;
  }, []);

  const childSignature = useMemo(
    () => group.children.map((c) => `${nodeKey(c)}:${getTreeStructureSignature(c)}`).join("|"),
    [group.children],
  );

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const activeKeys = new Set(group.children.map(nodeKey));
    for (const [key] of childElementsRef.current) {
      if (!activeKeys.has(key)) childElementsRef.current.delete(key);
    }

    const isHorizontal = group.direction === "horizontal";
    const containerPrimary = isHorizontal
      ? (latestSizeRef.current.width || host.clientWidth || 640)
      : (latestSizeRef.current.height || host.clientHeight || 480);

    const equalSize = Math.max(
      1,
      Math.floor(containerPrimary / Math.max(1, group.children.length)),
    );

    const viewDescriptors = group.children.map((child) => {
      const key = nodeKey(child);
      const childEl = getChildElement(key);
      const minSize = getSubtreeMinSize(child, group.direction);
      const initialViewSize = Math.max(minSize, equalSize);
      return {
        size: initialViewSize,
        view: {
          element: childEl,
          minimumSize: minSize,
          maximumSize: Number.POSITIVE_INFINITY,
          onDidChange: MonacoEvent.None,
          layout(size: number) {
            setChildSizes((prev) =>
              prev[key] === size ? prev : { ...prev, [key]: size },
            );
          },
        },
      };
    });

    const splitView = new SplitView(host, {
      orientation: isHorizontal ? 1 : 0,
      proportionalLayout: true,
      styles: {
        separatorBorder: {
          isTransparent: () => false,
          toString: () => "var(--wb-border-default)",
        },
      },
      descriptor: {
        size: containerPrimary,
        views: viewDescriptors,
      },
    });

    splitViewRef.current = splitView;
    splitView.distributeViewSizes();
    splitView.layout(containerPrimary);

    const resetDisposable = splitView.onDidSashReset(() => {
      splitView.distributeViewSizes();
    });

    return () => {
      resetDisposable.dispose();
      splitView.dispose();
      if (splitViewRef.current === splitView) {
        splitViewRef.current = null;
      }
      host.replaceChildren();
    };
    // Rebuild official SplitView only when child count/order/direction changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group.id, group.direction, childSignature, getChildElement]);

  useLayoutEffect(() => {
    const sv = splitViewRef.current;
    if (!sv) return;
    const primary = group.direction === "horizontal" ? width : height;
    if (primary > 0) {
      sv.layout(primary);
    }
  }, [group.direction, width, height]);

  return (
    <>
      <div
        ref={hostRef}
        className="wb-split-group-host"
        data-testid={`split-group-${group.id}`}
      />
      {group.children.map((child) => {
        const key = nodeKey(child);
        const childEl = getChildElement(key);
        const primary = childSizes[key];
        const childWidth =
          group.direction === "horizontal" ? (primary ?? Math.floor(width / group.children.length)) : width;
        const childHeight =
          group.direction === "vertical" ? (primary ?? Math.floor(height / group.children.length)) : height;
        return createPortal(
          <SplitNodeView
            node={child}
            width={childWidth}
            height={childHeight}
            runtime={runtime}
            rightSidebarVisible={rightSidebarVisible}
            paneCount={paneCount}
            activePaneId={activePaneId}
            maximizedPaneId={maximizedPaneId}
            onFocusPane={onFocusPane}
            onSplitPane={onSplitPane}
            onClosePane={onClosePane}
            onToggleMaximize={onToggleMaximize}
          />,
          childEl,
          key,
        );
      })}
    </>
  );
}

function SplitNodeView({
  node,
  width,
  height,
  runtime,
  rightSidebarVisible,
  paneCount,
  activePaneId,
  maximizedPaneId,
  onFocusPane,
  onSplitPane,
  onClosePane,
  onToggleMaximize,
}: {
  node: SplitNode;
  width: number;
  height: number;
  runtime: AppShellRuntime;
  rightSidebarVisible: boolean;
  paneCount: number;
  activePaneId: string;
  maximizedPaneId: string | null;
  onFocusPane: (paneId: string) => void;
  onSplitPane: (paneId: string, direction: SplitDirection) => void;
  onClosePane: (paneId: string) => void;
  onToggleMaximize: (paneId: string) => void;
}) {
  if (node.kind === "leaf") {
    return (
      <SplitLeafView
        leaf={node}
        runtime={runtime}
        rightSidebarVisible={rightSidebarVisible}
        paneCount={paneCount}
        activePaneId={activePaneId}
        isMaximized={maximizedPaneId === node.paneId}
        onFocusPane={onFocusPane}
        onSplitPane={onSplitPane}
        onClosePane={onClosePane}
        onToggleMaximize={onToggleMaximize}
      />
    );
  }

  return (
    <SplitGroupView
      group={node}
      width={width}
      height={height}
      runtime={runtime}
      rightSidebarVisible={rightSidebarVisible}
      paneCount={paneCount}
      activePaneId={activePaneId}
      maximizedPaneId={maximizedPaneId}
      onFocusPane={onFocusPane}
      onSplitPane={onSplitPane}
      onClosePane={onClosePane}
      onToggleMaximize={onToggleMaximize}
    />
  );
}

export function SplitPaneContainer({
  runtime,
  rightSidebarVisible,
}: {
  runtime: AppShellRuntime;
  rightSidebarVisible: boolean;
}) {
  const root = useSplitPaneStore((s) => s.root);
  const activePaneId = useSplitPaneStore((s) => s.activePaneId);
  const maximizedPaneId = useSplitPaneStore((s) => s.maximizedPaneId);
  const deletedIds = useSessionsStore((s) => s.deletedIds);
  const bootSyncedRef = useRef(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  const paneCount = useMemo(() => countSplitPanes(root), [root]);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const nextW = el.clientWidth;
      const nextH = el.clientHeight;
      setSize((prev) => (prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH }));
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const openIds = listSplitPanes(root)
      .map((leaf) => leaf.sessionId)
      .filter((id): id is string => Boolean(id));
    useSessionStore.getState().setPinnedSnapshotSessions(openIds);
  }, [root]);

  useEffect(() => {
    if (deletedIds.length === 0) return;
    const store = useSplitPaneStore.getState();
    for (const leaf of listSplitPanes(store.root)) {
      if (leaf.sessionId && deletedIds.includes(leaf.sessionId)) {
        store.setPaneSession(leaf.paneId, null);
      }
    }
  }, [deletedIds]);

  useEffect(() => {
    if (bootSyncedRef.current) return;
    if (paneCount === 1 && root.kind === "leaf" && root.sessionId === null && runtime.currentSessionId) {
      bootSyncedRef.current = true;
      useSplitPaneStore.getState().setPaneSession(root.paneId, runtime.currentSessionId);
    }
  }, [paneCount, root, runtime.currentSessionId]);

  const handleFocusPane = useCallback(
    (paneId: string) => {
      const state = useSplitPaneStore.getState();
      if (state.activePaneId === paneId) return;
      const target = findPaneById(state.root, paneId);
      if (!target) return;
      state.focusPane(paneId);
      syncForegroundToSession(runtime, target.sessionId);
    },
    [runtime],
  );

  const handleSplitPane = useCallback(
    (paneId: string, direction: SplitDirection) => {
      const res = useSplitPaneStore.getState().splitPane(paneId, direction);
      if (!res.ok) {
        runtime.showToast(`Maximum of ${MAX_SPLIT_PANES} split panels reached`);
        return;
      }
      syncForegroundToSession(runtime, null);
    },
    [runtime],
  );

  const handleClosePane = useCallback(
    (paneId: string) => {
      const res = useSplitPaneStore.getState().closePane(paneId);
      if (!res.closed) return;
      syncForegroundToSession(runtime, res.nextSessionId);
    },
    [runtime],
  );

  const handleToggleMaximize = useCallback((paneId: string) => {
    useSplitPaneStore.getState().toggleMaximizePane(paneId);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (runtime.placeholderView || runtime.settingsOpen || runtime.searchOpen) {
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (!mod || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "d") {
        e.preventDefault();
        e.stopPropagation();
        const activeId = useSplitPaneStore.getState().activePaneId;
        handleSplitPane(activeId, e.shiftKey ? "vertical" : "horizontal");
        return;
      }
      if (key === "w" && !e.shiftKey) {
        const state = useSplitPaneStore.getState();
        if (countSplitPanes(state.root) <= 1) return;
        e.preventDefault();
        e.stopPropagation();
        handleClosePane(state.activePaneId);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    handleClosePane,
    handleSplitPane,
    runtime.placeholderView,
    runtime.searchOpen,
    runtime.settingsOpen,
  ]);

  const maximizedLeaf = useMemo(
    () => (maximizedPaneId ? findPaneById(root, maximizedPaneId) : undefined),
    [maximizedPaneId, root],
  );

  const renderNode = maximizedLeaf ?? root;

  return (
    <div ref={containerRef} className="wb-split-container" data-testid="split-pane-container">
      <SplitNodeView
        node={renderNode}
        width={size.width}
        height={size.height}
        runtime={runtime}
        rightSidebarVisible={rightSidebarVisible}
        paneCount={paneCount}
        activePaneId={activePaneId}
        maximizedPaneId={maximizedPaneId}
        onFocusPane={handleFocusPane}
        onSplitPane={handleSplitPane}
        onClosePane={handleClosePane}
        onToggleMaximize={handleToggleMaximize}
      />
    </div>
  );
}
