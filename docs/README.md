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
| **3 — System Architecture** | [`docs/architecture.md`](./architecture.md) | Multi-process Electron + VS Code-aligned `src/app/` & `packages/` layout, brand-agnostic naming, and core runtime notes | Before structural, IPC, storage, or package changes |
| **3 — Chat, Host & Tools** | [`docs/chatAndAgentSystem.md`](./chatAndAgentSystem.md) | End-to-end Chat, Prompt Builder, Tool Packs, Tool Reuse/Safety, Zero-Timeout Permissions, and Markdown/Card rules | Before modifying Chat, Tools, Context, or Permissions |
| **3 — UI & Chrome Rules** | [`docs/uiRules.md`](./uiRules.md) | `UnifiedChatCard`, theme tokens (`globals.css`), Browser Sub-Agent UI lock, modals/dropdowns/scrollbars, and process boundaries | Before **any** UI/TSX/CSS change |
| **4 — Project Memory** | [`.agents/memory/project-map.md`](../.agents/memory/project-map.md) | Repository layer map, migration rules, and VS Code alignment | For architectural placement and migration |
| **4 — Historical & Legal** | [`docs/audit.md`](./audit.md), [`docs/skeletonStructure.md`](./skeletonStructure.md), [`docs/skeletonReport.md`](./skeletonReport.md), [`docs/changelog.md`](./changelog.md), [`docs/notices.md`](./notices.md) | Historical bug snapshots, skeleton loading work reports, release history, and third-party OSS legal notices | Historical context & OSS license compliance only |

---

## 2. Where Authoritative Rules Live

- **One Unified Brain & Anti-Duplication Rules:** [`docs/UNIFIED_BRAIN_A_TO_Z.md`](./UNIFIED_BRAIN_A_TO_Z.md) (Sections 1, 2, 7, 8, and 12 Absolute Rules)
- **Creative Intelligence & 14-Stage Self-Evolution Cycle (`OBSERVE -> ... -> LEARN`):** [`docs/UNIFIED_BRAIN_A_TO_Z.md`](./UNIFIED_BRAIN_A_TO_Z.md) (Sections 1A, 15, 16)
- **Open-Source Research, Integration Process & License Matrix:** [`docs/UNIFIED_BRAIN_A_TO_Z.md`](./UNIFIED_BRAIN_A_TO_Z.md) (Sections 4, 5, 14) + [`docs/notices.md`](./notices.md)
- **Development Priorities (A–F) & 10-Question Decision Framework:** [`docs/UNIFIED_BRAIN_A_TO_Z.md`](./UNIFIED_BRAIN_A_TO_Z.md) (Sections 1B, 1C)
- **Tool Registry, Safety Classification & Capability Reuse:** [`docs/UNIFIED_BRAIN_A_TO_Z.md`](./UNIFIED_BRAIN_A_TO_Z.md) (Section 9) + [`docs/chatAndAgentSystem.md`](./chatAndAgentSystem.md) (Section 2B)
- **Canonical Memory & Isolation:** [`docs/UNIFIED_BRAIN_A_TO_Z.md`](./UNIFIED_BRAIN_A_TO_Z.md) (Section 10)
- **Security, Sandbox, Privacy, Billing & Human Approval:** [`docs/UNIFIED_BRAIN_A_TO_Z.md`](./UNIFIED_BRAIN_A_TO_Z.md) (Sections 13, 15) + [`docs/architecture.md`](./architecture.md) (Section 3) + [`docs/uiRules.md`](./uiRules.md) (Section 4)
- **Verification, Evidence & No-False-Completion Standard:** [`docs/UNIFIED_BRAIN_A_TO_Z.md`](./UNIFIED_BRAIN_A_TO_Z.md) (Section 17) + [`AGENTS.md`](../AGENTS.md)

---

## 3. Core Non-Negotiable Principles

1. **One Unified Brain Only:** External open-source agents (Mastra, DeerFlow, Hermes Agent, Serena, OpenHands SDK, OpenCode, etc.) are research and capability sources — never parallel runtime Brains or duplicate stores inside Ninsor.
2. **Understanding & Creativity Over Memorized Scripts:** Prioritize problem understanding, reasoning, research, adaptive planning, verification, and controlled capability evolution within security, privacy, billing, licensing, and human-approval boundaries.
3. **Documentation Matches Reality:** Clearly distinguish `IMPLEMENTED`, `TESTED`, `RUNTIME VERIFIED`, `NOT TESTED`, and `PLANNED`. Never document a planned capability as shipped.
4. **Official-First Zero Custom Code:** Always inspect and use official installed packages and SDK/platform APIs (`@earendil-works/pi-coding-agent`, `monaco-editor`, `@radix-ui/*`, `lru-cache`, `fflate`, `jsonc-parser`, `jsonrepair`, `proper-lockfile`, Node/Electron/React official APIs); avoid hand-rolled custom implementations unless no official API exists.
5. **Process-Separated Small Modules (`<= 800` LOC):** Never create `800–2000+` line monolithic files; split processes into clean folders of small, focused modules connected via ES/TS imports (`scripts/checkArchitecture.ts` enforces `<= 800` LOC across `src/` and `packages/`).
6. **Clean Post-Test Repository:** Remove all temporary files created for testing/probing immediately after verification completes; keep permanent unit tests only inside `test/` subfolders.
