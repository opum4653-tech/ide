/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from ByteDance DeerFlow (`deerflow/agents/middlewares/model_length_finish_reason_middleware.py` & `safety_finish_reason_middleware.py`):
 *  Copyright (c) 2025 ByteDance Ltd. and/or its affiliates — MIT License.
 *--------------------------------------------------------------------------------------------*/

import type { BrainProcessor, ProcessOutputStepArgs } from "./processorTypes";

export function createFinishRecoveryProcessor(): BrainProcessor {
  let lengthRetries = 0;
  return {
    id: "brain-finish-recovery",
    name: "Finish Reason Length & Safety Recovery",
    processOutputStep(args: ProcessOutputStepArgs) {
      const msg = args.assistantMessage as {
        stopReason?: unknown;
        errorMessage?: unknown;
      };
      const stopReason = String(msg?.stopReason ?? "").toLowerCase();

      if (stopReason === "length" || stopReason === "max_tokens") {
        if (lengthRetries < 2) {
          lengthRetries += 1;
          args.abort(
            "Previous response hit the model output token limit and was truncated. Continue cleanly from where you left off with concise output.",
            { retry: true, metadata: { finishReason: stopReason, attempt: lengthRetries } },
          );
        }
        return;
      }

      if (stopReason === "content_filter" || stopReason === "safety") {
        args.abort(
          "Model response stopped due to provider safety/content policy filter. Rephrase or scope the request strictly to workspace engineering tasks.",
          { retry: false, metadata: { finishReason: stopReason } },
        );
        return;
      }

      lengthRetries = 0;
    },
  };
}
