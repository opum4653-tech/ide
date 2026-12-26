# Hybrid Rust Architecture & Selective Offload Plan (`STATUS: PLANNED`)

> **Authority & Status:** This document tracks the **planned (`PLANNED`)** selective Rust native offload architecture for the desktop IDE, CLI, and OS sandbox. Nothing in the new Rust crates described below is implemented yet (`NOT IMPLEMENTED` / `NOT TESTED`), and the local workstation currently has no `rustc`/`cargo` toolchain in `PATH`.
> **Canonical Rule:** Follow the One-Unified-Brain invariant in [`AGENTS.md`](../AGENTS.md) and [`docs/UNIFIED_BRAIN_A_TO_Z.md`](./UNIFIED_BRAIN_A_TO_Z.md). Do **not** rewrite the Electron shell, React workbench, or TypeScript `BrainAgentController` in Rust, and do **not** create a second parallel agent runtime.

---

## 1. Core Architectural Verdict (Hybrid VS Code / Cursor Model)

Shipping production AI IDEs (VS Code, Cursor, Windsurf) remain **TypeScript + Electron + Web/Monaco** at the application, UI, extension host, and AI orchestration layers, while pushing **OS isolation, native CLI launch, and CPU-bound indexing/search** down into **Rust** (`napi-rs` native addons or standalone sidecar binaries).

In this repository, several native/Rust foundations already exist (`EXISTING`):
- Search: `@vscode/ripgrep` (Rust binary, unpacked via `ASAR_UNPACK_GLOB` in [`scripts/packageWindows.ts`](../scripts/packageWindows.ts)).
- Image processing: `@silvia-odwyer/photon-node` (Rust-backed native module in [`package.json`](../package.json)).
- Storage & Terminal: Node native `node:sqlite` (`DatabaseSync` in `src/app/platform/storage/`) and `node-pty` native prebuilds.
- Packaging hook: `ASAR_UNPACK_GLOB` in [`scripts/packageWindows.ts`](../scripts/packageWindows.ts) already unpacks `**/*.node`, `**/*.exe`, `**/*.dll`, and `**/*.wasm`.

A full rewrite of 2,000+ TypeScript/React/Brain files into Rust has negative ROI and breaks direct access to official TypeScript SDKs (`@earendil-works/pi-coding-agent`, `@openai/agents-core`, `@anthropic-ai/sdk`, `@google/genai`, `@modelcontextprotocol/sdk`, Playwright). Instead, use **selective Rust offloading** where Rust delivers measurable startup, memory, parallelism, and OS security gains.

---

## 2. Classification Matrix: What Goes to Rust vs. What Stays in TypeScript

### Tier 1 — Move to Rust (`HIGH ROI` · `PLANNED`)

| Priority | Target Subsystem (Current Code) | Rust Form Factor | Why Rust Wins Here |
| --- | --- | --- | --- |
| **P1** | **OS Sandbox & Subprocess Runner** (`resources/windowsSandbox/windowsSandbox.cs`, `src/app/code/electronMain/deepseek/{windowsSandbox.ts, processTree.ts, subprocessRuntime.ts}`, `src/app/platform/agent/node/tools/terminal/`) | Standalone native binary (`sandbox.exe` / sidecar) using `windows-sys` on Windows, Landlock/seccomp on Linux, Seatbelt on macOS | Replaces the 972-line Windows-only C#/.NET P/Invoke (`winSandbox.exe`) with a single cross-platform native binary (~1–2 ms spawn, zero .NET runtime overhead, clean Job Object / Restricted Token / AppContainer enforcement inspired by Apache-2.0 `openai/codex` `codex-rs`). |
| **P2** | **Codebase Indexing, AST Parsing, Chunking, Embeddings & Secret Scan** (`src/app/code/electronMain/host/context/{codebaseIndexer.ts, codebaseParser.ts, codebaseEmbeddings.ts, chunkIndex.ts, repoMap.ts, tokenCount.ts, treeSitterGrammars.ts}`, bulk search/replace in `tools/fs/`, `secretScrubber.ts`) | `napi-rs` native Node addon (`*.node`) running off the JS event loop via `rayon` | Eliminates main/worker JS thread stalls on 10,000+ file repos; replaces heavy `tree-sitter-wasms` with native Rust `tree-sitter` grammars (shrinking `node_modules.asar`); performs multi-core `ignore` traversal, hashing, tokenization, and regex scrubbing natively. |
| **P3** | **Thin Terminal CLI / TUI Frontend** (`src/cli.ts`, `scripts/cli/cliMain.ts`, `scripts/packageWindows.ts` `bin/*.cmd`) | Standalone Rust CLI binary (`ratatui` + HTTP/SSE/JSON-RPC client) | Instant `<10 ms` CLI startup without requiring Node.js on the user's `PATH`; launches desktop GUI when given a path (`<cli> .`), or opens interactive TUI / `exec --json` connected to the running Agent Harness or spawned worker running the canonical TypeScript Brain. |
| **P4** | **High-Volume Git Status & Diff Engine** (`src/app/platform/agent/node/tools/git/`) | Integrated into the `napi-rs` native addon via `gix` (`gitoxide`) or `libgit2` | Avoids spawning repeated `git.exe` child processes on large working trees during status checks, worktree polling, and inline diff computation. |

### Tier 2 — Keep in TypeScript / Node (`DO NOT MOVE TO RUST`)

| Subsystem (Current Code) | Why Moving to Rust Is Counterproductive |
| --- | --- |
| **Unified Brain, Processors, Policy & Subagents** (`src/app/platform/agent/{common,node}/brain/`, `policy/`, `prompts/`, `subagents/`) | Tightly integrated with official TS SDKs (`@earendil-works/pi-coding-agent`, `@openai/agents-core`) and `node:sqlite`. Porting creates a forbidden parallel Brain and disconnects from upstream AI SDK updates. |
| **LLM Provider SDKs & MCP Client** (`src/app/platform/agent/node/endpoint/`, `src/app/platform/mcp/`) | Network/streaming bound (HTTP/SSE), not CPU bound; `@anthropic-ai/sdk`, `@google/genai`, `@earendil-works/pi-ai`, and `@modelcontextprotocol/sdk` ship first in TypeScript. |
| **Playwright Browser Tools** (`src/app/platform/agent/node/tools/browser/`, `electronMain/browser/`) | Relies on official Node.js Playwright bindings to control Chrome/Chromium/Edge; Rust has no equivalent first-party Playwright runtime. |
| **LSP Client Orchestration** (`src/app/code/electronMain/lsp/serverManager.ts`, `tools/ast/`) | External language servers (`typescript-language-server`, `pyright`, `rust-analyzer`) do the heavy analysis; Electron merely relays JSON-RPC. |
| **SQLite Persistence** (`src/app/platform/storage/`) | Already executes in native C/C++ via Node's built-in `node:sqlite` (`DatabaseSync`). |
| **Desktop Shell, Editor & React Workbench** (`src/app/{base,platform,editor,workbench,code}/`) | Chromium + Monaco Editor + React + Radix UI + `BrowserWindow` is the core VS Code/Cursor desktop stack; rewriting UI in Rust throws away Monaco and the entire UI layer. |

---

## 3. Target Integration Layout (Strict Naming & Packaging Rules)

Any future Rust workspace introduced under the repository root MUST obey [`AGENTS.md`](../AGENTS.md) and [`docs/architecture.md`](./architecture.md) §4:
- **Plain camelCase naming (NO hyphens `-`, underscores `_`, digits `0-9`, or brand names in filenames/folders)**:
  ```text
  native/                              # Planned Rust Cargo workspace (PLANNED)
  ├── Cargo.toml
  ├── crates/
  │   ├── sandbox/                     # P1: Cross-platform OS sandbox CLI binary
  │   ├── indexer/                     # P2/P4: napi-rs addon (parallel walk, tree-sitter, token/secret scan, git diff)
  │   └── cli/                         # P3: Thin Rust CLI/TUI client speaking Harness HTTP/SSE/JSON-RPC
  ```
- **TypeScript Fallback Contract (`Fail-Safe Parity`):**
  Every Rust `napi-rs` or sidecar integration behind `electronMain/` or `src/app/platform/agent/` MUST preserve an existing TypeScript fallback path behind a narrow interface until native prebuilds are verified across Windows `x64` (and any other supported target).

---

## 4. Open-Source Reuse & Licensing Guardrails (`docs/UNIFIED_BRAIN_A_TO_Z.md` §14)

- **Allowed permissive Rust crates (MIT / Apache-2.0):** `openai/codex` (`codex-rs` reference architecture — Apache-2.0), `napi-rs`, `tokio`, `ratatui`, `ignore`, `rayon`, `tree-sitter`, `windows-sys`, `gix` (`gitoxide`). Keep source attribution and `NOTICE`/`LICENSE` files intact for any adapted code.
- **Forbidden:** Do **not** pull `GPL` / `AGPL` Rust crates into the MIT desktop distribution.

---

## 5. Prerequisites Before Starting Implementation

1. **Toolchain setup:** `rustc` and `cargo` are not currently installed in `PATH` on this machine. Install `rustup` with the `x86_64-pc-windows-msvc` target + Visual Studio C++ Build Tools (or configure GitHub Actions native build workflows) before compiling P1–P4.
2. **Packaging wiring:** Update [`scripts/packageWindows.ts`](../scripts/packageWindows.ts) to bundle compiled `*.node` addons inside `resources/app/node_modules` (already auto-unpacked by `ASAR_UNPACK_GLOB`) and stage the P1 `sandbox.exe` / P3 CLI binary inside `release/win-unpacked/` (`bin/`).
3. **Verification gates:** Every Rust phase must ship unit tests (`cargo test`), TypeScript contract tests (`vitest`), and full `scripts/buildMain.ts` + installer verification before changing its status from `PLANNED` to `TESTED` / `RUNTIME VERIFIED`.
