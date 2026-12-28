/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Usage, type Model, type ModelProvider, type ModelRequest, type ModelResponse, type StreamEvent } from "@openai/agents-core";

export interface NinsorAgentModelInvokeRequest {
  system?: string;
  prompt: string;
  modelName?: string;
  signal?: AbortSignal;
}

export interface NinsorAgentModelInvokeResult {
  text: string;
  inputTokens?: number;
  outputTokens?: number;
  responseId?: string;
}

export type NinsorAgentModelInvokeFn = (request: NinsorAgentModelInvokeRequest) => Promise<NinsorAgentModelInvokeResult>;

function extractPromptText(input: ModelRequest["input"]): string {
  if (typeof input === "string") return input;
  const parts: string[] = [];
  for (const item of input) {
    if (!item || typeof item !== "object") continue;
    const rec = item as { content?: unknown; text?: unknown };
    if (typeof rec.text === "string") {
      parts.push(rec.text);
    } else if (typeof rec.content === "string") {
      parts.push(rec.content);
    } else if (Array.isArray(rec.content)) {
      for (const chunk of rec.content) {
        if (chunk && typeof chunk === "object" && typeof (chunk as { text?: unknown }).text === "string") {
          parts.push((chunk as { text: string }).text);
        }
      }
    }
  }
  return parts.join("\n").trim();
}

export class NinsorAgentModelAdapter implements Model {
  constructor(
    private readonly invoke: NinsorAgentModelInvokeFn,
    private readonly modelName?: string,
  ) {}

  async getResponse(request: ModelRequest): Promise<ModelResponse> {
    const result = await this.invoke({
      system: request.systemInstructions,
      prompt: extractPromptText(request.input),
      modelName: this.modelName,
      signal: request.signal,
    });
    const inputTokens = result.inputTokens ?? 0;
    const outputTokens = result.outputTokens ?? 0;
    const usage = new Usage({
      requests: 1,
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
    });
    return {
      usage,
      responseId: result.responseId,
      output: [
        {
          type: "message",
          role: "assistant",
          status: "completed",
          content: [{ type: "output_text", text: result.text }],
        },
      ],
    };
  }

  async *getStreamedResponse(request: ModelRequest): AsyncIterable<StreamEvent> {
    const response = await this.getResponse(request);
    const first = response.output[0];
    const firstContent = first && first.type === "message" ? first.content[0] : undefined;
    const text =
      firstContent && typeof firstContent === "object" && "type" in firstContent && firstContent.type === "output_text"
        ? firstContent.text
        : "";
    if (text) {
      yield { type: "output_text_delta", delta: text };
    }
    yield {
      type: "response_done",
      response: {
        id: response.responseId ?? "",
        usage: {
          requests: response.usage.requests,
          inputTokens: response.usage.inputTokens,
          outputTokens: response.usage.outputTokens,
          totalTokens: response.usage.totalTokens,
        },
        output: [
          {
            type: "message",
            role: "assistant",
            status: "completed",
            content: [{ type: "output_text", text }],
          },
        ],
      },
    };
  }
}

export class NinsorAgentModelProvider implements ModelProvider {
  constructor(private readonly invoke: NinsorAgentModelInvokeFn) {}

  getModel(modelName?: string): Model {
    return new NinsorAgentModelAdapter(this.invoke, modelName);
  }
}

export function createNinsorModelProvider(invoke: NinsorAgentModelInvokeFn): ModelProvider {
  return new NinsorAgentModelProvider(invoke);
}
