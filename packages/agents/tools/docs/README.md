# Shared Agent Tools

Shared tool implementations and guard layers organized in official Microsoft VS Code-style domain modules (zero loose root files).

## Structure

- `src/index.ts` — Barrel export for core shared tool helpers.
- `src/common/` — Shared tool primitives (`toolOutput.ts`, `toolSafety.ts`, `memory.ts`, `modelBridge.ts`, `sessionMetadataBridge.ts`).
- `src/terminal/` — `monitor/`, `pty/`, `output/`, `policy/`, `index.ts`, `test/`
- `src/fs/` — `read/`, `write/` (incl. `applyPatch.ts`), `workspace/`, `index.ts`, `test/`
- `src/ast/` — `lsp/` (incl. `diagnosticsTools.ts`), `symbols/` (incl. `repomapTools.ts`), `edit/`, `index.ts`
- `src/git/` — `core/` (incl. `gitTools.ts`), `branch/`, `commit/`, `index.ts`, `test/`
- `src/guard/` — `security/`, `verify/`, `runtime/`, `index.ts`, `test/`
- `src/toolchain/` — `build/`, `packages/`, `tasks/`, `index.ts`, `test/`
- `src/workflow/` — `tasks/`, `continuity/`, `files/`, `scaffold/`, `index.ts`
- `src/browser/` — Browser and web tools (`index.ts`, `webTools.ts`).
- `src/ide/` — IDE integration tools (`commands.ts`, `marketplace.ts`, `workspace.ts`, `calendarPiExtension.ts`, `index.ts`, `test/`).
- `src/data/`, `src/debug/`, `src/eval/`, `src/notebook/`, `src/router/` — Compact single-responsibility domain modules.
- `test/` — Consolidated cross-tool integration and eval tests.
