/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  type ReactNode,
} from "react";
import {
  INITIAL_NOTICE_STATE,
  makeNotice,
  NOTICE_EXIT_ANIMATION_MS,
  NOTICE_VISIBLE_MS,
  noticeReducer,
  type NoticeItem,
  type NoticeState,
  type NoticeType,
} from "@/lib/stream/notices/noticeReducer";

export interface NoticeStore {
  state: NoticeState;
  push: (message: string, type?: NoticeType) => NoticeItem;
  markOldestExiting: () => void;
  remove: (id: string) => void;
}

const NoticeStoreContext = createContext<NoticeStore | null>(null);

export function NoticeStoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(noticeReducer, INITIAL_NOTICE_STATE);
  const store = useMemo<NoticeStore>(
    () => ({
      state,
      push: (message, type = "info") => {
        const notice = makeNotice(message, type);
        dispatch({ type: "add", notice });
        return notice;
      },
      markOldestExiting: () => dispatch({ type: "mark_oldest_exiting" }),
      remove: (id) => dispatch({ type: "remove", id }),
    }),
    [state],
  );
  return (
    <NoticeStoreContext.Provider value={store}>
      {children}
    </NoticeStoreContext.Provider>
  );
}

export function useNoticeStore(): NoticeStore {
  const ctx = useContext(NoticeStoreContext);
  if (ctx) return ctx;

  const [state, dispatch] = useReducer(noticeReducer, INITIAL_NOTICE_STATE);
  return useMemo<NoticeStore>(
    () => ({
      state,
      push: (message, type = "info") => {
        const notice = makeNotice(message, type);
        dispatch({ type: "add", notice });
        return notice;
      },
      markOldestExiting: () => dispatch({ type: "mark_oldest_exiting" }),
      remove: (id) => dispatch({ type: "remove", id }),
    }),
    [state],
  );
}

export function NoticeList({ className }: { className?: string }) {
  const { state, markOldestExiting, remove } = useNoticeStore();

  const visibleIds = state.visible.map((n) => n.id).join("|");
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    state.visible.forEach((notice) => {
      timers.push(
        setTimeout(() => {
          markOldestExiting();
        }, NOTICE_VISIBLE_MS),
      );
      if (notice.exiting) {
        timers.push(
          setTimeout(() => {
            remove(notice.id);
          }, NOTICE_VISIBLE_MS + NOTICE_EXIT_ANIMATION_MS),
        );
      }
    });
    return () => timers.forEach(clearTimeout);

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleIds]);

  if (state.visible.length === 0) return null;

  return (
    <div
      className={`notice-shelf${className ? ` ${className}` : ""}`}
      role="status"
      aria-live="polite"
      data-testid="notice-shelf"
    >
      {state.visible.map((notice) => (
        <NoticeChip key={notice.id} notice={notice} />
      ))}
    </div>
  );
}

function NoticeChip({ notice }: { notice: NoticeItem }) {
  return (
    <span
      className={`notice-chip notice-chip--${notice.type}${notice.exiting ? " notice-chip--exiting" : ""}`}
      data-testid={`notice-${notice.type}`}
      role="alert"
      aria-live={notice.type === "error" ? "assertive" : "polite"}
    >
      {notice.message}
    </span>
  );
}
