/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Agent, type InputGuardrail, type OutputGuardrail, type Tool } from "@openai/agents-core";
import type { z } from "zod";
import { SUBAGENT_REGISTRY, type SubagentName } from "../../../../packages/agents/main/subagents";

export type { Agent, InputGuardrail, OutputGuardrail, Tool, SubagentName };

export interface SdkAgentConfig<TOutput extends z.ZodTypeAny | undefined = undefined> {
  name: string;
  instructions: string;
  tools?: Tool<unknown>[];
  handoffs?: Agent<any, any>[];
  inputGuardrails?: InputGuardrail[];
  outputGuardrails?: OutputGuardrail<any>[];
  outputType?: TOutput;
  model?: string;
}

export function defineAgent<TOutput extends z.ZodTypeAny | undefined = undefined>(
  config: SdkAgentConfig<TOutput>,
): Agent<unknown, TOutput extends z.ZodTypeAny ? TOutput : "text"> {
  return new Agent({
    name: config.name,
    instructions: config.instructions,
    ...(config.tools ? { tools: config.tools } : {}),
    ...(config.handoffs ? { handoffs: config.handoffs } : {}),
    ...(config.inputGuardrails ? { inputGuardrails: config.inputGuardrails } : {}),
    ...(config.outputGuardrails ? { outputGuardrails: config.outputGuardrails } : {}),
    ...(config.outputType ? { outputType: config.outputType } : {}),
    ...(config.model ? { model: config.model } : {}),
  }) as Agent<unknown, TOutput extends z.ZodTypeAny ? TOutput : "text">;
}

export function defineInputGuardrail(
  name: string,
  check: (inputText: string) => Promise<{ blocked: boolean; reason?: string }> | { blocked: boolean; reason?: string },
): InputGuardrail {
  return {
    name,
    async execute({ input }) {
      const text = typeof input === "string" ? input : JSON.stringify(input);
      const result = await check(text);
      return {
        tripwireTriggered: result.blocked,
        outputInfo: result.blocked ? { reason: result.reason ?? `Blocked by guardrail: ${name}` } : { ok: true },
      };
    },
  };
}

export function listBuiltinSubagents(): SubagentName[] {
  return Object.keys(SUBAGENT_REGISTRY) as SubagentName[];
}

export function getBuiltinSubagent(name: SubagentName): Agent<any, any> {
  return SUBAGENT_REGISTRY[name];
}
