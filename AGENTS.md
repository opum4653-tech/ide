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
   [`docs/NINIDE.md`](./docs/NINIDE.md), and [`.agents/AGENTS.md`](./.agents/AGENTS.md)).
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
2. **Zero Oversized Monolithic Files (`<= 800` LOC Hard Gate) & Strict No-Hyphen Naming:** Never build single files of `800`, `900`, `1000`, or `2000+` lines. Decompose distinct processes into focused subfolders with small single-purpose modules (`< 350` LOC preferred, strictly `<= 800` LOC enforced across `src/` and `extensions/` by `scripts/checkArchitecture.ts`) wired together via explicit TypeScript imports, using plain VS Code camelCase naming (**no hyphens (`-`), underscores (`_`), numbers (`0-9`), or brand names in any folder name, file name, or `@app/*` alias**).
3. **Mandatory Post-Test Cleanup:** Delete every temporary file, test fixture, probe script, or debug artifact created for verification before concluding work. Permanent tests live strictly inside dedicated `test/` subfolders, and the working tree must remain clean.
4. **TypeScript-First (`.ts` Over `.tsx` — MANDATORY):** Always implement logic, state, controllers, services, resolvers, helpers, IPC, event wiring, and tests in plain `.ts` files wherever JSX is not strictly required. Even inside UI areas, never use `.tsx` unless the file genuinely renders React/JSX UI — keep `.tsx` files thin, minimal, and strictly presentational.

Use the project skills in `.agents/skills/` for UI design, VS Code-inspired
architecture, and agent-skill or Codex-plugin work. Keep changes scoped,
preserve license notices for reused upstream code, and verify behavior with the
narrowest relevant checks.

All workbench/UI code MUST strictly follow one uniform code and visual
structure: **BEFORE creating or modifying any UI component, card, modal, overlay,
or style**, the agent MUST first inspect `src/app/workbench/browser/styles/globals.css`,
`tokens.css`, `modals.css`, `dropdown.css`, `settings.css`, and `messages.css`
and obey our theme/card rules (Day Mode & Dark Mode parity via `--wb-bg-*` /
`--wb-card-bg` / `--wb-text-*` tokens — never hardcoded light-only or dark-only
colors; strictly borderless cards/buttons with ZERO card borders anywhere —
never apply `border`, `outline` border rings, or `inset box-shadow` borders
to any card, tile, or option box; separate cards only via `--wb-card-bg`,
`--wb-card-hover-bg`, `--wb-bg-active`, gap spacing, and HiDPI hairline
`--wb-divider-*`; frameless titlebar clearance
`top: var(--ob-titlebar-height, 32px)` for overlays/lightboxes; shared
`@app/primitives` `Select`/`DropdownMenu` and `@app/dialogs` `ModalShell`
— never raw `<select>`; zero `!important` hacks; uniform section/heading structure).
Every data-loading view, panel, preview, or card MUST also implement all four
official Skeleton Loading pillars from `@app/primitives` (`Skeleton`,
`SkeletonShapeBlock`, `SkeletonCard`, `SkeletonCardGrid` backed by
`react-loading-skeleton` and `--wb-skeleton-*` tokens — **Skeleton Loading UI**,
**Content Placeholder**, **Shimmer Effect**, and card-matched **Skeleton Card** —
never bare `"Loading..."` strings, custom `@keyframes`, or mismatched card bars).
Likewise, every empty, idle, or zero-data view, panel, sidebar, editor,
terminal, or startup backdrop MUST render the single-source VS Code-aligned
**`WorkbenchWatermark`** from `@app/primitives` (`--wb-watermark-*` Light/Dark
tokens and `@app/product` brand label — see [`docs/architecture.md`](./docs/architecture.md) §6),
never plain unbranded `"Empty"` / `"No items"` text or duplicate ad-hoc SVG
logos. See [`.agents/AGENTS.md`](./.agents/AGENTS.md) and
[`src/app/workbench/contrib/AGENTS.md`](./src/app/workbench/contrib/AGENTS.md)
for the complete checklist.
