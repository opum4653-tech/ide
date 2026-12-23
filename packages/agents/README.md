# `packages/agents/` — Built-In Agent Subsystem

Self-contained built-in Agent Subsystem for NinIDE (not an extension).

## Dependency Rule (One-Way)
- `src/app/code/electronMain/` → `packages/agents/` (allowed via `configureAgentHost(deps)`).
- `packages/agents/` → `src/app/code/electronMain/` or `electron` (**forbidden**).

## Layout
- `contracts/` — Pure types, ports, and `AgentHostDeps` registry (`configureAgentHost` / `getAgentHostDeps` / `resetAgentHost`).
- `context/` — Codebase indexing, prompt building, token counting, compaction, and unified search engine.
- `policy/` — Declarative hooks, permission gates, review gates, and workbench scope policy.
- `brain/` — Single canonical Brain controller, goals, memory, workflows, signals, observability, and `PiModelProvider`.
- `tools/` — Shared VS Code-style domain-modular agent tools.
- `main/` — Main agent host and self-contained `@openai/agents-core` subagents (`browser`, `common`, `execution`, `handoff`, `orchestration`, `search`, `team`).
