# Handoff Subagent

Detects and imports skills, rules, MCP server configs, and session summaries from external coding agents (Claude Code, Cursor, Antigravity, Codex).

## Structure

- `src/detector.ts` — Read-only external agent detection and session summary extraction.
- `src/importer.ts` — Secret-scrubbed skill, rule, MCP, and handoff document importer.
- `src/index.ts` — Module barrel export.
- `test/handoff.test.ts` — End-to-end detector and importer tests.
- `prompts/` — Reserved for handoff continuation prompts.
