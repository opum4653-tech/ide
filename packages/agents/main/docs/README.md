# Main Agent

Primary agent host runtime, portable core (`src/portable/` / `@app/agent`), and all nested subagents (`subagents/`).

## Structure

- `src/` — Main agent host runtime (`agentHost.ts`, `agentPrompt.ts`, `core/`, etc.).
- `src/portable/` — Framework-agnostic `@app/agent` engine verified by `scripts/checkAgentBoundary.ts`.
- `subagents/` — Nested subagent modules (`team`, `browser`, `search`, `execution`, `orchestration`, `handoff`, `common`), each with its own `src/`, `docs/`, `prompts/`, and `test/`.
- `prompts/` — Reserved for main agent prompt templates.
- `test/` — Main agent tests.
