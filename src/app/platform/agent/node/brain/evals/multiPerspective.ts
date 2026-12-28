/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Nous Research Hermes Agent (`agent/mixture_of_agents.py` & `agent/background_review.py`):
 *  Copyright (c) 2025 Nous Research — MIT License.
 *--------------------------------------------------------------------------------------------*/

import type { BrainModelInvoker } from "../../providers/modelAdapter";

export interface PerspectiveCritique {
  perspective: "architect" | "security" | "edgeCases";
  verdict: "pass" | "warn" | "block";
  summary: string;
}

export interface MultiPerspectiveReport {
  overallVerdict: "pass" | "warn" | "block";
  critiques: PerspectiveCritique[];
  synthesizedGuidance: string;
}

const PERSPECTIVES: ReadonlyArray<{ id: PerspectiveCritique["perspective"]; prompt: string }> = [
  {
    id: "architect",
    prompt: "Review strictly for modularity, API compatibility, lifecycle cleanup, and state consistency.",
  },
  {
    id: "security",
    prompt: "Review strictly as a Red-Team auditor for path escapes, command injection, secret leaks, and privilege bypasses.",
  },
  {
    id: "edgeCases",
    prompt: "Review strictly for boundary conditions, null/empty inputs, concurrency races, and failure recovery.",
  },
];

export class MultiPerspectiveReviewer {
  constructor(private readonly invoker?: BrainModelInvoker) {}

  async review(subject: string, contextText?: string, signal?: AbortSignal): Promise<MultiPerspectiveReport> {
    if (!this.invoker) {
      const hasDanger = /\b(?:eval\s*\(|rm\s+-rf|execSync\s*\(|child_process\b)/i.test(subject);
      const critiques: PerspectiveCritique[] = PERSPECTIVES.map((p) => ({
        perspective: p.id,
        verdict: hasDanger && p.id === "security" ? "warn" : "pass",
        summary:
          hasDanger && p.id === "security"
            ? "Heuristic scan flagged potentially dangerous execution/eval construct; verify confinement."
            : `${p.id} static baseline check completed (no model invoker configured).`,
      }));
      return {
        overallVerdict: hasDanger ? "warn" : "pass",
        critiques,
        synthesizedGuidance: hasDanger
          ? "Audit flagged execution/eval constructs before applying changes."
          : "No static anomalies found.",
      };
    }

    const critiques = await Promise.all(
      PERSPECTIVES.map(async (p): Promise<PerspectiveCritique> => {
        try {
          const raw = await this.invoker!({
            systemPrompt: `${p.prompt} Begin with PASS:, WARN:, or BLOCK: on the first line, followed by concise concrete findings.`,
            userPrompt: `Subject:\n${subject.slice(0, 8000)}${contextText ? `\n\nContext:\n${contextText.slice(0, 4000)}` : ""}`,
            role: "fast",
            signal,
          });
          const upper = raw.trim().toUpperCase();
          const verdict: PerspectiveCritique["verdict"] = upper.startsWith("BLOCK")
            ? "block"
            : upper.startsWith("WARN")
              ? "warn"
              : "pass";
          return { perspective: p.id, verdict, summary: raw.trim().slice(0, 1200) };
        } catch (err) {
          return {
            perspective: p.id,
            verdict: "warn",
            summary: `Review unavailable: ${err instanceof Error ? err.message : String(err)}`,
          };
        }
      }),
    );

    const overallVerdict: MultiPerspectiveReport["overallVerdict"] = critiques.some((c) => c.verdict === "block")
      ? "block"
      : critiques.some((c) => c.verdict === "warn")
        ? "warn"
        : "pass";

    return {
      overallVerdict,
      critiques,
      synthesizedGuidance: critiques.map((c) => `[${c.perspective}:${c.verdict}] ${c.summary}`).join("\n\n"),
    };
  }

  /**
   * Second-opinion reasoning consultation (OpenHands `ask_oracle` parity) routed through
   * the Brain's governed `ModelInvoker` (respecting `billingPolicy` and `localOnlyMode`).
   */
  async consultOracle(
    question: string,
    contextText?: string,
    signal?: AbortSignal,
  ): Promise<{ verdict: "pass" | "warn"; recommendation: string }> {
    const cleanQuestion = question.trim();
    if (!cleanQuestion) {
      return { verdict: "warn", recommendation: "Oracle consultation skipped: empty question." };
    }
    if (!this.invoker) {
      return {
        verdict: "warn",
        recommendation: "No reasoning model invoker available; fall back to local verification checks.",
      };
    }
    try {
      const reply = await this.invoker({
        systemPrompt:
          "You are the Oracle — an impartial principal engineering advisor. Give a sharp, concrete second-opinion recommendation, call out hidden assumptions/failure modes, and keep advice directly actionable.",
        userPrompt: `Question:\n${cleanQuestion.slice(0, 8000)}${contextText ? `\n\nContext:\n${contextText.slice(0, 4000)}` : ""}`,
        role: "coordinator",
        preferDistinctModel: true,
        signal,
      });
      return {
        verdict: "pass",
        recommendation: reply.trim().slice(0, 4000) || "No recommendation returned.",
      };
    } catch (err) {
      return {
        verdict: "warn",
        recommendation: `Oracle consultation unavailable: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }
}
