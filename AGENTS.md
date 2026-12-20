# Agent instructions

Before making changes, read [`.agents/AGENTS.md`](./.agents/AGENTS.md), the
[master documentation index](./docs/README.md), and the relevant project memory.
Instructions in a more specific `AGENTS.md` take precedence; UI work under
`src/app/workbench/contrib/` must also follow
[`src/app/workbench/contrib/AGENTS.md`](./src/app/workbench/contrib/AGENTS.md).

## Canonical Brain, Tool & Governance Rules (MANDATORY)

Before any Brain, Tool, Memory, Multi-Agent, Prompt, Security, or Evolution work,
every development agent MUST:

1. Read [`docs/UNIFIED_BRAIN_A_TO_Z.md`](./docs/UNIFIED_BRAIN_A_TO_Z.md) and the
   relevant architecture docs ([`docs/architecture.md`](./docs/architecture.md),
   [`docs/chatAndAgentSystem.md`](./docs/chatAndAgentSystem.md),
   [`docs/uiRules.md`](./docs/uiRules.md)).
2. Inspect the canonical implementation (`host/agent/brain/`, `host/agent/tools/`)
   before designing or creating new components; reuse and extend existing Brain
   and Tool capabilities rather than creating parallel Brains or duplicate stores.
3. Follow the open-source research, integration, and licensing policy in
   `docs/UNIFIED_BRAIN_A_TO_Z.md` (Sections 4, 5, 14) and never import GPL code
   (e.g., `src/serena/`) into MIT Ninsor.
4. Preserve sandboxing, permission checks, secret scrubbing, tenant isolation,
   privacy, billing, and human-approval gates.
5. Update affected documentation after verified implementation, report exact
   evidence and test results (distinguishing `IMPLEMENTED`, `TESTED`,
   `RUNTIME VERIFIED`, `NOT TESTED`, and `PLANNED`), and **stop to request
   clarification** whenever a proposed change conflicts with an unresolved
   architectural decision.

## Mandatory Official-First, Modular Architecture & Clean-Workspace Rules

Every coding agent working anywhere in this repository MUST strictly obey:

1. **Official-First, Avoid Custom Code:** Always search for and use official installed packages, platform SDKs (`@earendil-works/pi-coding-agent`, `@earendil-works/pi-ai`, `monaco-editor`, `@radix-ui/*`, `lru-cache`, `fflate`, `jsonc-parser`, `jsonrepair`, `proper-lockfile`, `lodash`, Node/Electron/React/TypeScript APIs) before writing custom implementations. Custom project code is permitted ONLY when no official library or platform API supports the requirement cleanly.
2. **Zero Oversized Monolithic Files (`<= 800` LOC Hard Gate):** Never build single files of `800`, `900`, `1000`, or `2000+` lines. Decompose distinct processes into focused subfolders with small single-purpose modules (`< 350` LOC preferred, strictly `<= 800` LOC enforced across `src/` and `packages/` by `scripts/checkArchitecture.ts`) wired together via explicit TypeScript imports, using plain VS Code naming (no hyphens, underscores, numbers, or brand names in filenames/folders).
3. **Mandatory Post-Test Cleanup:** Delete every temporary file, test fixture, probe script, or debug artifact created for verification before concluding work. Permanent tests live strictly inside dedicated `test/` subfolders, and the working tree must remain clean.

Use the project skills in `.agents/skills/` for UI design, VS Code-inspired
architecture, and agent-skill or Codex-plugin work. Keep changes scoped,
preserve license notices for reused upstream code, and verify behavior with the
narrowest relevant checks.

All workbench/UI code MUST strictly follow one uniform code and visual
structure (shared `@app/ui-primitives` `Select`/`DropdownMenu` with rounded
spaced popups via `dropdown.css` — never raw `<select>`, shared `--wb-font-size-*`
tokens and `--wb-*` border/surface tokens in `globals.css`, and uniform
section/heading structure with zero parallel or duplicate page classes). See
[`.agents/AGENTS.md`](./.agents/AGENTS.md) for the exact rules.
