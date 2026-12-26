# `@app/sdk` — Unified Agent SDK

OpenHands-style unified TypeScript SDK for Ninsor, wrapping:
- **`@openai/agents-core`** (`Agent`, `Runner`, `InputGuardrail`, `OutputGuardrail`, `tool`)
- **`PiModelProvider`** (`src/app/platform/agent/node/endpoint/openaiModelProvider.ts`) for multi-provider LLM execution
- **`AgentSdkClient` / `AgentConversation`** for remote Harness HTTP/SSE streaming

## Local Mode (In-Process)
```ts
import { createLocalRunner, createWorkspace, defineAgent, defineInputGuardrail } from "@app/sdk";

const workspace = createWorkspace(process.cwd());
const agent = defineAgent({
  name: "helper",
  instructions: "Answer concisely.",
  inputGuardrails: [
    defineInputGuardrail("no-empty", (text) => ({ blocked: !text.trim(), reason: "Empty input" })),
  ],
});

const runner = createLocalRunner({
  modelInvoker: async ({ prompt }) => ({ text: `Echo: ${prompt}` }),
});
const result = await runner.run(agent, "hello");
```

## Remote Mode (Desktop Harness HTTP/SSE)
```ts
import { AgentSdkClient } from "@app/sdk";

const client = AgentSdkClient.connect({ baseUrl: "http://127.0.0.1:PORT" });
const conv = client.conversation({ cwd: process.cwd() });
conv.onEvent((event) => console.log(event));
await conv.send("Review this repository");
```
