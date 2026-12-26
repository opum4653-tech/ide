# Team Subagent

Consolidated Agent Teams module combining the former `@app/teamTeam` workspace service and `host/agent/subagents/teams/` runtime.

## Structure

- `src/service.ts` — `Team` AppService, tenant access checks, `mountTeam`, `teamToolsHandlers`.
- `src/ninsorAgent.ts` — Ninsor Agent extension tool definitions (`team_create`, `team_status`, `team_delete`).
- `src/teamConfig.ts` — Experimental Agent Teams settings, env flag, and teammate model selection.
- `src/teamStore.ts` — Atomic persisted team records and per-agent mailboxes with untrusted-message tagging.
- `src/teamRunner.ts` — Background teammate execution lifecycle, signals, and shutdown.
- `src/teamTools.ts` — Guarded tools (`teamSpawn`, `teamList`, `teamMessage`, `teamTasks`, `teamShutdown`).
- `src/index.ts` — Module barrel export.
- `test/teamStore.test.ts` — Unit and integration tests for config, store, mailboxes, runner, and task ownership.
- `prompts/` — Reserved for team subagent prompt templates.

## Aliases

- `@app/teamTeam` → `src/service.ts` (pure Tier-1 service contract)
- `@app/team/ninsorAgent` → `src/ninsorAgent.ts`
- `@app/agents/team` → `src/index.ts`
- `@app/agents/team/tools` → `src/teamTools.ts`
