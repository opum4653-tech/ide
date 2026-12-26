/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Check, HelpCircle } from "lucide-react";
import {
  useQuestionStore,
  selectQuestionForSession,
  type QuestionItem,
  type QuestionOption,
} from "@app/state/questionStore";
import { ninsorAgentResolveQuestion } from "@app/contract/ninsorAgentClient";

export function normalizeQuestionOption(opt: string | QuestionOption): QuestionOption {
  if (typeof opt === "string") return { label: opt };
  return {
    label: typeof opt?.label === "string" ? opt.label : String(opt ?? ""),
    description: typeof opt?.description === "string" ? opt.description : undefined,
    ...(typeof opt?.recommended === "boolean" ? { recommended: opt.recommended } : {}),
  };
}

function QuestionInlineCardInner({ sessionId }: { sessionId: string | null }) {
  const head = useQuestionStore(selectQuestionForSession(sessionId));
  const lastResolution = useQuestionStore((s) => (sessionId ? s.lastResolution?.[sessionId] : undefined));
  const dismiss = useQuestionStore((s) => s.dismiss);
  const clearResolution = useQuestionStore((s) => s.clearResolution);
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [customInputs, setCustomInputs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const firstInputRef = useRef<HTMLInputElement>(null);

  const handleToggleOption = useCallback((q: QuestionItem, label: string) => {
    setSelections((prev) => {
      const current = prev[q.id] ?? [];
      if (q.multiSelect) {
        const exists = current.includes(label);
        return {
          ...prev,
          [q.id]: exists ? current.filter((v) => v !== label) : [...current, label],
        };
      }
      return { ...prev, [q.id]: [label] };
    });
    if (!q.multiSelect) {
      setCustomInputs((prev) => {
        const next = { ...prev };
        delete next[q.id];
        return next;
      });
    }
  }, []);

  const handleCustomInput = useCallback((q: QuestionItem, value: string) => {
    setCustomInputs((prev) => ({ ...prev, [q.id]: value }));
    if (!q.multiSelect && value.trim()) {
      setSelections((prev) => {
        const next = { ...prev };
        delete next[q.id];
        return next;
      });
    }
  }, []);

  const handleSubmit = async () => {
    if (!head || busy) return;
    setBusy(true);
    const answers: Record<string, string | string[]> = {};
    const annotations: Record<string, { notes?: string }> = {};
    for (const q of head.questions) {
      const key = q.question || q.id;
      const selected = selections[q.id] ?? [];
      const custom = (customInputs[q.id] ?? "").trim();
      if (q.multiSelect) {
        const merged = custom ? [...selected, custom] : selected;
        if (merged.length > 0) answers[key] = merged;
        if (custom) annotations[key] = { notes: custom };
      } else if (selected.length > 0) {
        answers[key] = selected[0]!;
        if (custom) annotations[key] = { notes: custom };
      } else if (custom) {
        answers[key] = "Other";
        annotations[key] = { notes: custom };
      }
    }
    try {
      const summary = Object.values(answers)
        .map((v) => (Array.isArray(v) ? v.join(", ") : v))
        .filter(Boolean)
        .slice(0, 2)
        .join(" · ");
      dismiss(head.requestId, head.sessionId, {
        title: head.title || "Assistant question",
        outcome: "answered",
        ...(summary ? { summary } : {}),
      });
      await ninsorAgentResolveQuestion(head.requestId, {
        answers,
        annotations: Object.keys(annotations).length ? annotations : undefined,
      });
    } catch (e) {
      console.error("resolve question failed", e);
    } finally {
      setBusy(false);
      setSelections({});
      setCustomInputs({});
    }
  };

  const handleCancel = async () => {
    if (!head || busy) return;
    setBusy(true);
    try {
      dismiss(head.requestId, head.sessionId, {
        title: head.title || "Assistant question",
        outcome: "dismissed",
      });
      await ninsorAgentResolveQuestion(head.requestId, { cancelled: true });
    } catch (e) {
      console.error("cancel question failed", e);
    } finally {
      setBusy(false);
      setSelections({});
      setCustomInputs({});
    }
  };

  const hasAnswer = head?.questions.some(
    (q) => (selections[q.id]?.length ?? 0) > 0 || (customInputs[q.id] ?? "").trim().length > 0,
  ) ?? false;

  useEffect(() => {
    if (!head) return;
    firstInputRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) void handleCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [head?.requestId, busy]);

  if (!head) {
    if (!lastResolution || !sessionId) return null;
    return (
      <div className="question-resolution-pill" data-testid="question-resolution-pill" role="status">
        <span className="question-resolution-pill__badge">
          {lastResolution.outcome === "answered" ? "Answered" : "Dismissed"}
        </span>
        <span className="question-resolution-pill__text">
          {lastResolution.title}
          {lastResolution.summary ? ` — ${lastResolution.summary}` : ""}
        </span>
        <button
          type="button"
          className="question-resolution-pill__close"
          onClick={() => clearResolution(sessionId)}
          aria-label="Clear question status"
        >
          ×
        </button>
      </div>
    );
  }

  return (
    <section
      className="question-inline-card"
      aria-labelledby="question-inline-title"
      data-testid="question-inline-card"
    >
      <div className="question-inline-card__head">
        <div className="question-inline-card__identity">
          <span className="question-inline-card__icon" aria-hidden="true">
            <HelpCircle size={15} strokeWidth={1.85} />
          </span>
          <div className="question-inline-card__titles">
            <span className="question-inline-card__eyebrow">Clarification needed</span>
            <h3 id="question-inline-title" className="question-inline-card__title">
              {head.title || "Assistant question"}
            </h3>
          </div>
        </div>
        <span className="question-inline-card__count">
          {head.questions.length} {head.questions.length === 1 ? "question" : "questions"}
        </span>
      </div>

      <div className="question-inline-card__body">
        {head.questions.map((q, index) => {
          const selectedList = selections[q.id] ?? [];
          const normalizedOptions = (q.options ?? []).map(normalizeQuestionOption);
          return (
            <div key={q.id} className="question-inline-card__item">
              <div className="question-inline-card__prompt">
                <span className="question-inline-card__num">{index + 1}</span>
                <span>{q.question}</span>
              </div>
              {normalizedOptions.length > 0 && (
                <div
                  className="question-inline-card__options"
                  role={q.multiSelect ? "group" : "radiogroup"}
                  aria-label={q.question}
                >
                  {normalizedOptions.map((opt) => {
                    const isSelected = selectedList.includes(opt.label);
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        role={q.multiSelect ? "checkbox" : "radio"}
                        aria-checked={isSelected}
                        className={
                          "question-inline-card__option" +
                          (isSelected ? " question-inline-card__option--selected" : "")
                        }
                        onClick={() => handleToggleOption(q, opt.label)}
                        disabled={busy}
                      >
                        <span
                          className={
                            "question-inline-card__indicator" +
                            (q.multiSelect ? " question-inline-card__indicator--box" : "") +
                            (isSelected ? " question-inline-card__indicator--checked" : "")
                          }
                          aria-hidden="true"
                        >
                          {isSelected && (q.multiSelect ? <Check size={11} strokeWidth={2.4} /> : <span className="question-inline-card__dot" />)}
                        </span>
                        <span className="question-inline-card__option-text">
                          <span className="question-inline-card__option-label">
                            {opt.label}
                            {(opt.recommended || /\(Recommended\)\s*$/i.test(opt.label)) && (
                              <span className="question-inline-card__recommended" data-testid="question-option-recommended">
                                Recommended
                              </span>
                            )}
                          </span>
                          {opt.description && (
                            <span className="question-inline-card__option-desc">{opt.description}</span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              <input
                ref={index === 0 ? firstInputRef : undefined}
                type="text"
                className="question-inline-card__custom"
                placeholder="Or type a custom answer…"
                value={customInputs[q.id] ?? ""}
                onChange={(event) => handleCustomInput(q, event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && hasAnswer && !busy) void handleSubmit();
                }}
                disabled={busy}
              />
            </div>
          );
        })}
      </div>

      <div className="question-inline-card__footer">
        <span className="question-inline-card__hint">Esc to skip</span>
        <div className="question-inline-card__actions">
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => void handleCancel()}
            disabled={busy}
          >
            Skip
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => void handleSubmit()}
            disabled={busy || !hasAnswer}
          >
            {busy ? "Submitting…" : "Submit"}
          </button>
        </div>
      </div>
    </section>
  );
}

export const QuestionInlineCard = memo(QuestionInlineCardInner);
