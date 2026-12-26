# `@app/agents` — Core Platform Agent (`src/app/platform/agent/`)

Core desktop AI agent subsystem following the `microsoft/vscode` platform layer convention (`common/`, `browser/`, `node/`, `test/`, `docs/`):
1. `common/` — Pure TypeScript agent contracts, ports, bridge protocol, validation, and runtime config (`tsconfig.common.json`, zero Node/Electron).
2. `browser/` — Workbench IPC/RPC client (`agentClient.ts`).
3. `node/` — Core agent engine (`brain/`, `context/`, `endpoint/`, `policy/`, `prompts/`, `agent/`, `host/`, `tools/`, `subagents/`, `sdk/`).
4. `test/` — Unit and integration test suites (`node/`, `sdk/`).

Auth & Billing remain strictly outside the agent in `src/app/platform/authentication/` and `src/app/code/electronMain/casdoor/`, wired via `BillingPort` in `common/contracts/runtimePorts.ts`.
