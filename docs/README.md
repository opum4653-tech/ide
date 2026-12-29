# Ninsor Documentation Index & Authority Hierarchy

> **Master Index for All Future Coding Agents and Contributors.**
> Always start here and follow the authority hierarchy below before designing, modifying, or integrating any subsystem.

---

## 1. Documentation Authority Hierarchy

| Tier | Document | Authority & Role | When to Read |
|---|---|---|---|
| **1 — Root Entry** | [`AGENTS.md`](../AGENTS.md) | Mandatory repository entry point for all coding agents | **Every task**, before any code or doc change |
| **1 — Agent Handbook** | [`.agents/AGENTS.md`](../.agents/AGENTS.md) | Detailed engineering, UI, IPC, security, naming, and verification rules | **Every task** |
| **2 — Canonical Brain Master** | [`docs/UNIFIED_BRAIN_A_TO_Z.md`](./UNIFIED_BRAIN_A_TO_Z.md) | Authoritative specification for Ninsor's Unified Creative Brain, One-Brain-Only invariant, OSS integration policy, Self-Evolution cycle, 12 Governance Rules, Priorities A–F, and Decision Framework | Before **any** Brain, Tool, Memory, Prompt, Multi-Agent, Eval, Security, or Evolution work |
| **3 — System Architecture** | [`docs/architecture.md`](./architecture.md) | Multi-process Electron + VS Code-aligned `src/app/` & `extensions/` layout, hyphen-free & brand-agnostic naming, and core runtime notes | Before structural, IPC, storage, or module changes |
| **3 — Rust Hybrid Plan** | [`docs/rustArchitecture.md`](./rustArchitecture.md) | Selective Rust offload architecture (`PLANNED`): OS sandbox, `napi-rs` codebase indexer/parser, and thin CLI vs. TypeScript core | Before introducing native Rust crates (`napi-rs` / sidecar binaries) |
| **2 — Complete Reference** | [`docs/NINIDE.md`](./NINIDE.md) | Brain, tools, memory, permissions, voice, workflow and verification reference (status labels included) | Before modifying Chat, Tools, Context, Permissions, or Voice |
| **3 — UI & Chrome Rules** | [`.agents/AGENTS.md`](../.agents/AGENTS.md) | Theme tokens (`globals.css`), shared dialogs/dropdowns/scrollbars, page structure, and process boundaries | Before **any** UI/TSX/CSS change |
| **4 — Project Memory** | [`.agents/memory/project-map.md`](../.agents/memory/project-map.md) | Repository layer map, migration rules, and VS Code alignment | For architectural placement and migration |
| **4 — Brain Readiness Plan** | [`docs/BRAIN_READINESS_PLAN.md`](./BRAIN_READINESS_PLAN.md) | Tracked list of Brain robustness, routing, language and evidence work with status labels | Before starting or reporting Brain work |
| **4 — Claude Code Parity** | [`docs/CLAUDE_CODE_PARITY.md`](./CLAUDE_CODE_PARITY.md) | Capability comparison against Claude Code with status and next actions | Before adding agent capabilities |
| **4 — Remaining Tasks** | [`docs/REMAINING_TASKS.md`](./REMAINING_TASKS.md) | Tracked list of open app, Brain and documentation tasks with status labels and blockers | Before starting or reporting open-task work |
| **4 — Feature Build Tasks** | [`docs/AGENT_FEATURE_TASKS.md`](./AGENT_FEATURE_TASKS.md) | Task breakdown for seven Claude Code parity features (Agent Teams, Monitor, CodeHost, Output styles, Statusline, Session background, Managed agents) | Before building any of these seven features |

---

## 2. Where Authoritative Rules Live

- **One Unified Brain & Anti-Duplication Rules:** [`docs/UNIFIED_BRAIN_A_TO_Z.md`](./UNIFIED_BRAIN_A_TO_Z.md) (Sections 1, 2, 7, 8, and 12 Absolute Rules)
- **Creative Intelligence & 14-Stage Self-Evolution Cycle (`OBSERVE -> ... -> LEARN`):** [`docs/UNIFIED_BRAIN_A_TO_Z.md`](./UNIFIED_BRAIN_A_TO_Z.md) (Sections 1A, 15, 16)
- **Open-Source Research, Integration Process & License Matrix:** [`docs/UNIFIED_BRAIN_A_TO_Z.md`](./UNIFIED_BRAIN_A_TO_Z.md) (Sections 4, 5, 14)
- **Development Priorities (A–F) & 10-Question Decision Framework:** [`docs/UNIFIED_BRAIN_A_TO_Z.md`](./UNIFIED_BRAIN_A_TO_Z.md) (Sections 1B, 1C)
- **Tool Registry, Safety Classification & Capability Reuse:** [`docs/UNIFIED_BRAIN_A_TO_Z.md`](./UNIFIED_BRAIN_A_TO_Z.md) (Section 9) + [`docs/NINIDE.md`](./NINIDE.md) (Section 6)
- **Canonical Memory & Isolation:** [`docs/UNIFIED_BRAIN_A_TO_Z.md`](./UNIFIED_BRAIN_A_TO_Z.md) (Section 10) + [`docs/NINIDE.md`](./NINIDE.md) (Section 10)
- **Security, Sandbox, Privacy, Billing & Human Approval:** [`docs/UNIFIED_BRAIN_A_TO_Z.md`](./UNIFIED_BRAIN_A_TO_Z.md) (Sections 13, 15) + [`docs/architecture.md`](./architecture.md) (Section 3) + [`.agents/AGENTS.md`](../.agents/AGENTS.md)
- **UI, Watermark & Chrome Rules:** [`AGENTS.md`](../AGENTS.md),
  [`.agents/AGENTS.md`](../.agents/AGENTS.md),
  [`docs/architecture.md`](./architecture.md) (Section 6 — Mandatory UI Watermark System), and
  [`src/app/workbench/contrib/AGENTS.md`](../src/app/workbench/contrib/AGENTS.md)
  (Light/Dark `--wb-*`, `--wb-skeleton-*`, & `--wb-watermark-*` tokens, zero card borders, 4-pillar
  card-matched Skeleton Loading UI & `WorkbenchWatermark` via `@app/primitives`, shared dialogs/dropdowns/scrollbars)
- **Verification, Evidence & No-False-Completion Standard:** [`docs/UNIFIED_BRAIN_A_TO_Z.md`](./UNIFIED_BRAIN_A_TO_Z.md) (Section 17) + [`AGENTS.md`](../AGENTS.md)
- **Pre-Push CI & Windows `.exe` Build Gate:** [`docs/architecture.md`](./architecture.md) (Section 7 — mandatory full 5-target `npm run typecheck` including tests, lockfile parity, `checkArchitecture.ts`, `verifyUiBoundaries.ts`, `buildMain`, and `build:renderer`)

---

## 3. Core Non-Negotiable Principles

1. **One Unified Brain Only:** External open-source agents (Mastra, DeerFlow, Hermes Agent, Serena, OpenHands SDK, OpenCode, etc.) are research and capability sources — never parallel runtime Brains or duplicate stores inside Ninsor.
2. **Understanding & Creativity Over Memorized Scripts:** Prioritize problem understanding, reasoning, research, adaptive planning, verification, and controlled capability evolution within security, privacy, billing, licensing, and human-approval boundaries.
3. **Documentation Matches Reality:** Clearly distinguish `IMPLEMENTED`, `TESTED`, `RUNTIME VERIFIED`, `NOT TESTED`, and `PLANNED`. Never document a planned capability as shipped.
4. **Official-First Zero Custom Code:** Always inspect and use official installed packages and SDK/platform APIs (`@earendil-works/pi-coding-agent`, `monaco-editor`, `@radix-ui/*`, `lru-cache`, `fflate`, `jsonc-parser`, `jsonrepair`, `proper-lockfile`, Node/Electron/React official APIs); avoid hand-rolled custom implementations unless no official API exists.
5. **Process-Separated Small Modules (`<= 800` LOC):** Never create `800–2000+` line monolithic files; split processes into clean folders of small, focused modules connected via ES/TS imports (`scripts/checkArchitecture.ts` enforces `<= 800` LOC across `src/` and `extensions/`).
6. **Clean Post-Test Repository:** Remove all temporary files created for testing/probing immediately after verification completes; keep permanent unit tests only inside `test/` subfolders.
7. **TypeScript-First (`.ts` Over `.tsx`):** Always use plain `.ts` wherever JSX is not strictly required (controllers, services, state, resolvers, helpers, IPC, and non-JSX tests). Even in UI folders, use `.tsx` only for thin presentational components that must render UI markup.
8. **Mandatory UI Watermark Across All Empty & Idle Surfaces:** Every empty editor, chat, terminal, sidebar, review, side panel, and startup surface MUST render the single-source VS Code-aligned **`WorkbenchWatermark`** (`@app/primitives`) powered by `@app/product` and `--wb-watermark-*` Light/Dark tokens (`docs/architecture.md` §6) — never bare unbranded `"Empty"` / `"No items"` text.
9. **Mandatory Pre-Push Windows CI & Full Typecheck Parity:** Before any commit/push on `main`, every change MUST pass all five `npm run typecheck` targets (root tests + main + preload + worker + renderer), lockfile sync, architecture/UI gates, `buildMain`, and `build:renderer` (`docs/architecture.md` §7) so `.github/workflows/build-windows.yml` builds cleanly to `.exe`.
