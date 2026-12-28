/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import {
  agentsDefaultsGet,
  agentsDefaultsSave,
  onDefaultsChanged,
  onThinkingLevelUpdate,
  ninsorAgentSetThinkingLevel,
} from "@app/contract/ninsorAgentClient";
import type { ThinkingLevel } from "@app/workbench";

function isThinkingLevel(value: string | null): value is ThinkingLevel {
  return (
    value === "off" ||
    value === "minimal" ||
    value === "low" ||
    value === "medium" ||
    value === "high" ||
    value === "xhigh"
  );
}

export function useThinkingLevel(
  sessionId: string | null,
  onToast?: (msg: string) => void,
) {
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingLevel>(() => {
    try {
      const saved = window.localStorage.getItem("app.thinkingLevel");
      if (isThinkingLevel(saved)) return saved;
    } catch {
      // ignore storage access errors
    }
    return "medium";
  });

  useEffect(() => {
    let active = true;
    void agentsDefaultsGet()
      .then((defaults) => {
        if (active && defaults.defaultThinkingLevel) {
          setThinkingLevel(defaults.defaultThinkingLevel);
          try {
            window.localStorage.setItem("app.thinkingLevel", defaults.defaultThinkingLevel);
          } catch {
            // ignore
          }
        }
      })
      .catch(() => undefined);

    let unlisten: (() => void) | undefined;
    let unlistenThinking: (() => void) | undefined;
    void onDefaultsChanged((defaults) => {
      if (active && defaults.defaultThinkingLevel) {
        setThinkingLevel(defaults.defaultThinkingLevel);
      }
    })
      .then((fn) => {
        if (!active) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);

    void onThinkingLevelUpdate((payload) => {
      if (!active || !payload?.level) return;
      if (payload.sessionId && sessionId && payload.sessionId !== sessionId) return;
      setThinkingLevel(payload.level);
      try {
        window.localStorage.setItem("app.thinkingLevel", payload.level);
      } catch {
        // ignore
      }
    })
      .then((fn) => {
        if (!active) fn();
        else unlistenThinking = fn;
      })
      .catch(() => undefined);

    return () => {
      active = false;
      unlisten?.();
      unlistenThinking?.();
    };
  }, [sessionId]);

  const handleThinkingChange = useCallback(
    (next: ThinkingLevel) => {
      const prev = thinkingLevel;
      setThinkingLevel(next);
      try {
        window.localStorage.setItem("app.thinkingLevel", next);
      } catch {
        // ignore
      }
      if (!sessionId) {
        void agentsDefaultsGet()
          .then((current) => agentsDefaultsSave({ ...current, defaultThinkingLevel: next }))
          .catch(() => undefined);
        return;
      }
      void ninsorAgentSetThinkingLevel(sessionId, next)
        .then((res) => {
          const applied = res?.level ?? next;
          setThinkingLevel(applied);
          try {
            window.localStorage.setItem("app.thinkingLevel", applied);
          } catch {
            // ignore
          }
          void agentsDefaultsGet()
            .then((current) => agentsDefaultsSave({ ...current, defaultThinkingLevel: applied }))
            .catch(() => undefined);
          if (applied !== next) {
            onToast?.(`Active model supports reasoning effort "${applied}" (clamped from "${next}")`);
          }
        })
        .catch(() => {
          setThinkingLevel(prev);
          onToast?.("Failed to toggle reasoning effort");
        });
    },
    [sessionId, thinkingLevel, onToast],
  );

  return { thinkingLevel, handleThinkingChange };
}
