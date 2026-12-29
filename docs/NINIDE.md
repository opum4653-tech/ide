# Ninsor Complete Brain, Tools and Architecture Reference

> This is the single canonical Markdown reference for the Ninsor `docs/` directory.
> Status labels: **IMPLEMENTED**, **TESTED**, **RUNTIME VERIFIED**, **PARTIAL**, **PLANNED**, and **NOT TESTED**.

## 1. Architectural Authority

Ninsor is an Electron + TypeScript desktop system following VS Code-aligned layers:

- `src/app/code/electronMain/`: Electron Main, Agent Host, Brain, tools, permissions, LSP, browser, IPC and storage.
- `src/app/code/electronPreload/`: context-isolated typed bridge.
- `src/app/code/electronBrowser/`: renderer bootstrap.
- `src/app/base/`: low-level disposables, events and IPC primitives.
- `src/app/platform/`: reusable platform and agent contracts.
- `src/app/workbench/`: React/TypeScript workbench and UI packages.
- `packages/`: runtime, storage, capability and shared domain packages.

The canonical runtime Brain is [BrainAgentController](../src/app/code/electronMain/host/agent/brain/controller/agentController.ts). External agent implementations are research sources only; Ninsor does not run parallel Serena, Hermes, DeerFlow, Mastra or OpenHands Brain controllers.

## 2. End-to-End Brain Graph

```mermaid
flowchart TD
  U[User message] --> I[Turn intent classifier]
  I --> C{Casual, workspace or web}
  C -->|Casual| CON[Minimal contract + clarification]
  C -->|Workspace| WC[Rules, environment, memory, skills, folders]
  C -->|Web| WEB[Web-only tools]
  CON --> PIPE[Canonical processor pipeline]
  WC --> PIPE
  WEB --> PIPE
  PIPE --> SAN[Input sanitizer]
  SAN --> DAN[Dangled tool repair]
  DAN --> OUT[Tool output budget]
  OUT --> PIN[Context pin]
  PIN --> NOTE[Task notes]
  NOTE --> CL[Clarifier and impact gate]
  CL -->|Ambiguous| AQ[askQuestions]
  CL -->|Clear| PLAY[Strategy playbook]
  PLAY --> SEM[Semantic recall]
  SEM --> EXPECT[Expected reply]
  EXPECT --> GOAL[Goal state]
  GOAL --> TASK[Task graph]
  TASK --> LOOP[Stuck and loop detector]
  LOOP --> MEM[Observational and working memory]
  MEM --> FINISH[Finish recovery]
  AQ -->|User answer| PIPE
  FINISH --> MODEL[Model execution]
  MODEL --> ROUTE[Mode and tool routing]
  ROUTE --> RISK[Pre-execution risk analyzer]
  RISK --> SAFE[Safety, sandbox and permission gate]
  SAFE --> TOOL[Tool execution]
  TOOL --> LOOPB[Loop breaker]
  TOOL --> RECEIPT[Tool and verification receipt]
  RECEIPT --> CRITIC[Critic and goal judge]
  CRITIC -->|Continue| RETRY[Bounded corrective retry]
  CRITIC -->|Done| SETTLE[Before-settle evidence checks]
  SETTLE -->|Citation/quote failure| RETRYE[One bounded correction]
  SETTLE -->|Valid or no source evidence| ANSWER[Final response]
  RETRYE -->|Still invalid| WARN[Visible validation warning]
  RETRY --> PIPE
```

## 3. Processor Pipeline

The canonical ordered pipeline is:

1. Input sanitizer
2. Dangling tool-call repair
3. Tool-output budget
4. Context-pin processor
5. Task-notes processor
6. Clarifier and impact gate
7. Strategy-playbook recall
8. Semantic recall
9. Expected-reply coordinator
10. Goal-state signal
11. Task-state processor
12. Stuck detector
13. Observational/working-memory processor
14. Finish-recovery processor

The built-in hook pipeline also has a trailing-assistant guard, working-memory signal drain and signal lane.

## 4. Brain Capabilities

| Area                       | Implemented Capability                                                                                                                                                                                                                                                | Status                                           |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Conversation               | Intent-aware minimal contract, no greeting-specific scripts; deterministic intent and clarification classifiers cover English, romanized Bangla and Bangla script                                                                                                                                                                                                           | **IMPLEMENTED / TESTED**                         |
| Clarification              | `askQuestions` with single, multi-select and free-text answers                                                                                                                                                                                                        | **IMPLEMENTED / TESTED**                         |
| No guessing                | Vague write/build/fix prompts block speculative execution and require clarification                                                                                                                                                                                   | **IMPLEMENTED / TESTED**                         |
| Execution modes            | Agent, plan, ask and debug tool boundaries                                                                                                                                                                                                                            | **IMPLEMENTED / TESTED**                         |
| Planning                   | Task DAG, plan approval, revise/reject/resume workflows                                                                                                                                                                                                               | **IMPLEMENTED / TESTED**                         |
| Goals                      | Durable goal state, budget pause and post-settlement goal judge                                                                                                                                                                                                       | **IMPLEMENTED / TESTED**                         |
| Memory                     | Working, observational, scoped, project, knowledge and history memory                                                                                                                                                                                                 | **IMPLEMENTED / TESTED**                         |
| Context                    | Context pins, compaction watchdog, output budget and window coherence                                                                                                                                                                                                 | **IMPLEMENTED / TESTED**                         |
| Search                     | Path, trigram/ripgrep, symbol, TS AST, hybrid semantic/BM25, dependency graph and knowledge graph                                                                                                                                                                     | **IMPLEMENTED / TESTED**                         |
| Freshness                  | Live filesystem verification, mutation overlay and stale-hit removal                                                                                                                                                                                                  | **IMPLEMENTED / TESTED**                         |
| Loop protection            | Identical tool calls, alternating calls, repeated errors, monologue loops and context-overflow thrashing                                                                                                                                                              | **IMPLEMENTED / TESTED**                         |
| Recovery                   | Dangling-call repair, bounded retries and finish-reason recovery                                                                                                                                                                                                      | **IMPLEMENTED / TESTED**                         |
| Critic                     | Post-edit verification and optional model critique                                                                                                                                                                                                                    | **IMPLEMENTED / TESTED**                         |
| Evidence finalization      | Verification evidence classification for dedicated checks and workspace shell/execution commands (`tools/guard/verificationEvidence.ts`); citation and action-claim checks are not present in the current tree           | **PARTIAL / TESTED**                             |
| Cloud execution            | No cloud execution module exists in the current tree (earlier contract references were stale)                                                                                                                                                                                  | **NOT IMPLEMENTED; no provider or launch path** |
| Risk                       | Pre-execution risk classification and high/critical human approval                                                                                                                                                                                                    | **IMPLEMENTED / TESTED**                         |
| Skills                     | Discover/read `SKILL.md` from native and compatible roots, including `.github/skills`; enforce model-invocation disable flags and product metadata; reject fork-only skills until isolated execution exists; label content untrusted and attach scope/hash provenance | **PARTIAL / TESTED**                             |
| Custom agent profiles      | User-defined Ninsor assistants/presets; workspace `.github/agents/*.agent.md` and user `~/.copilot/agents` role prompts load through `gray-matter` with official frontmatter (`name`, `description`, `tools`, `model`, `disable-model-invocation`, `user-invocable`). Tool aliases (`read`, `search`, `edit`, `execute`, `web`, `agent`, `todo`) and read-only flags are enforced on child sessions. Handoffs are not implemented.                                                                     | **PARTIAL / TESTED**                             |
| Reusable prompt files      | Import workspace `.github/prompts/*.prompt.md` and user `.prompt.md` files from the existing global command directory; display `description`/`argument-hint` and pass trailing slash input; prompt-variable expansion is not implemented                              | **PARTIAL / TESTED**                             |
| Organization customization | Organization/enterprise-managed custom agents and instructions from a remote service                                                                                                                                                                                  | **NOT IMPLEMENTED**                              |
| External workspace rules   | Workspace/user rules, including `.github/instructions/*.instructions.md` with `applyTo` globs, plus always-apply and existing glob metadata                                                                                                                           | **IMPLEMENTED / TESTED**                         |
| Subagents                  | Search, execution, browser, batch DAG, sub-run/wait, swarm, worktrees, and chat activity cards (status, live step, worker results, open child chat)                                                                                                                  | **IMPLEMENTED / TESTED**                         |
| Dynamic scaling            | Memory-pressure-aware index/search backpressure and shared subagent concurrency governor                                                                                                                                                                              | **IMPLEMENTED / TESTED**                         |
| Security                   | Secret scrubbing, workspace confinement, sandbox, permissions, tenant and billing guards                                                                                                                                                                              | **IMPLEMENTED / TESTED**                         |

Skill content is guidance only and `skillRead` never executes skill code. Skills load through the pi SDK skill loader (`host/piResources/skills.ts`), which honors `disable-model-invocation`; `skillRead` (`subagents/orchestration/knowledge.ts`) lists and reads `SKILL.md` files from `.agents/skills`, the user skill root and the product skills directory. Product metadata filtering, `context: fork` rejection, untrusted framing and hash provenance are not present in the current tree. Skill-specific tool allowlists and isolated fork execution are not implemented.

Workspace `.github/agents/*.agent.md` and user `~/.copilot/agents` role prompts load in `subagents/common/agentCatalog.ts` with `gray-matter`. The catalog derives read-only presets from the tool selection. Child sessions enforce the preset tool allowlist, read-only filtering and the nested-spawn block in `subagents/common/toolPolicy.ts` (unit-tested; live app run not verified). Agent handoffs are not implemented.

Main-chat subagent calls (`subRun`, `swarmRun`, `multiAgent`, `batchTask`, `team*`, `subWait`, `agentCatalog`, `computerUse`) render as task cards with readable verbs and agent icons. Card bodies show status, live progress, per-worker results, and an Open chat action for child sessions with a known `childSessionId` (`controller/tool/subagent.ts`, `components/SubagentToolBody.tsx`). `pi://subagent` spawn events now carry a description, and progress events forward partial step text (`agent/subagentEvents.ts`). Unit-tested; live app rendering not verified. Copilot-style inline nested tool streams inside each chat message are not implemented; live child activity appears in the card and the existing composer bar/sidebar.

## 5. Search Brain

```mermaid
flowchart TD
  Q[Query] --> C[Intent and repository classification]
  C --> P[Adaptive plan]
  P -->|Parallel| PATH[Path index]
  P -->|Parallel| SYM[Symbol and FTS5]
  P -->|Parallel| AST[Bounded TS AST]
  P -->|Parallel| TXT[Trigram and ripgrep]
  P -->|Parallel| SEM[Hybrid semantic BM25]
  P -->|Parallel| DEP[Dependency graph]
  P -->|Parallel| KNOW[Knowledge graph]
  PATH --> RRF[RRF fusion]
  SYM --> RRF
  AST --> RRF
  TXT --> RRF
  SEM --> RRF
  DEP --> RRF
  KNOW --> RRF
  RRF --> DISK[Live disk verification]
  DISK --> END{Enough evidence?}
  END -->|No| LADDER[Adaptive fallback ladder]
  LADDER --> RRF
  END -->|Yes| RESULT[Ranked verified evidence]
```

Search work is adaptive rather than capped by a fixed repository file count or depth. Results remain bounded in transport/output only by memory pressure and the currently available host resources.

## 6. Tool Catalog and Capabilities

### 6.1 How Tool Availability Works

The effective tool set is assembled at runtime from the tools registered by the
agent runtime, the selected Brain mode, the current turn's workspace/web intent,
and loaded profile, plugin, browser, and MCP extensions. A tool appearing in this
reference does not mean it is installed, active, authorized, or available in
every session.

[`toolSearch`](../src/app/code/electronMain/host/agent/tools/router/toolSearch.ts)
queries the runtime registry (`getAllTools`) by tool name, description,
keywords, and selected synonyms. It can filter by one of the static domain
packs below or by the dynamic `mcp` prefix, then activate matching registered
tools for subsequent turns. It cannot create a missing tool, install an
extension, bypass a mode filter, or grant permission. Activated tools are
evicted after eight turns without use.

| Brain/workbench mode | Tool-router mode | Effective policy                                                                     |
| -------------------- | ---------------- | ------------------------------------------------------------------------------------ |
| Build                | `agent`          | Normal coding and execution tools, subject to turn intent and guards.                |
| Explore              | `ask`            | Read-only tools; workspace mutation and execution tools are filtered out.            |
| Plan                 | `plan`           | Read-only tools plus the specific plan/task-management tools allowed by the catalog. |
| Debug                | `debug`          | Debug, test, read, and execution tools, subject to safety and permissions.           |

Casual turns expose only the clarification tool. Web-only turns expose
clarification plus web search/fetch. These are routing rules, not a guarantee
that a natural-language request was classified correctly. The `ask` and `plan`
filters are not authorization boundaries: guarded-tool checks, sandboxing,
permissions, and approval gates still apply independently.

### 6.2 Core Runtime Tools

- File and text operations: `read`, `grep`, `find`, `ls`, `write`, `edit`,
  `multiEdit`, `apply_patch`. Calling `read` on a directory returns a sorted
  directory listing instead of an EISDIR error (in both the built-in read
  wrapper and the `appFsTools` read override used by chat). `edit` and
  `multiEdit` healing also accepts blocks copied from `readBatch` numbered
  output (`N| text` / `L10| text`).
- Command execution: platform shell (`powershell` on Windows, otherwise
  `bash`), `apply_command`, persistent PTY/process tools, and guarded
  `runtimeInspect` for checking currently available runtimes.
- Brain and planning: `askQuestions`, `planSet`, `planGet`, `submitPlan`,
  `taskSet`, `taskWrite`, `taskUpdate`, `taskComplete`, `taskCheck`, `todoList`,
  `goalManage`, `workingMemoryUpdate`.
- Search and discovery: `toolSearch`, `codebaseSearch`, `terminalSearch`,
  `searchSubagent`, `executionSubagent`, `codeMode`, `codeRank`,
  `workspaceSymbols`.
- Network: `web_search`, `web_fetch`; availability depends on registered
  providers and permissions.

### 6.3 Static Domain Packs

The names below are the current `DOMAIN_PACKS` entries in
[`catalog.ts`](../src/app/code/electronMain/host/agent/tools/router/catalog.ts).
Pack membership is a discovery filter; it is not the full runtime registry.

| Pack            | Tool names                                                                                                                                                                                                                                                                                           | Capability                                                                                                                                                                                                                   |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fs`            | `fsStat`, `fsTree`, `fsCopy`, `fsMove`, `fsTrash`, `fsRenameBatch`, `fsHash`, `fsDiff`, `compareFiles`, `dirCreate`, `viewImage`, `multiEdit`, `zipCreate`, `zipExtract`, `docRead`                                                                                                                  | Inspect paths and file metadata, compare/hash files, copy/move/trash/rename, create directories, edit multiple files, inspect images, and read/create/extract archives or supported documents.                               |
| `ast`           | `astOutline`, `astDef`, `astRefs`, `astCalls`, `astFnBody`, `astRenamePreview`, `astRename`, `astTypecheck`, `astImports`, `astDeadCode`, `astInsertAfterSymbol`, `astInsertBeforeSymbol`, `astReplaceSymbolBody`, `codeFormat`, `workspaceSymbols`, `lspDiagnostics`, `lspDefinition`, `lspReferences`, `lspRename` | Navigate symbols and call sites (TS Compiler API with Tree-sitter multi-language fallback in `astOutline`/`astFnBody` for Python, Rust, Go, C/C++, Java), inspect function bodies/imports, preview or perform supported refactors, typecheck, format code, search workspace symbols, read language-server diagnostics, and run LSP definition/references/rename for TypeScript/JavaScript, Python, PHP, Go and Rust when a language server is installed. |
| `ide`           | `openEditors`, `searchResults`, `terminalSelection`, `terminalLastCommand`, `pluginInstall`, `ideCommand`                                                                                                                                                                                            | Read active editor/search/terminal context and invoke supported IDE or plugin operations.                                                                                                                                    |
| `notebook`      | `notebookSummary`, `notebookCellOutput`, `notebookCreate`, `notebookEdit`, `notebookRunCell`                                                                                                                                                                                                         | Inspect notebook metadata and outputs, create/edit notebooks, and execute cells.                                                                                                                                             |
| `git`           | `git_status`, `git_diff`, `git_log`, `scmChanges`, `githubRepo`, `gitBranches`, `gitBranch`, `gitSwitch`, `gitWorktree`, `gitStage`, `gitCommit`, `gitStash`, `gitRemote`, `gitBlame`, `gitSearch`, `gitConflicts`                                                                                   | Inspect repository state and history; search Git/GitHub; manage branches, worktrees, staging, commits, stashes, remotes, blame, and conflicts. Mutations remain guarded.                                                     |
| `terminal`      | `ptySpawn`, `ptySend`, `ptyRead`, `ptyList`, `ptyKill`, `procList`, `procKill`, `portCheck`, `envRead`, `bgStart`, `bgLogs`, `monitor`                                                                                                                                                                          | Start and interact with persistent terminals/background processes, inspect output/processes/environment/ports, and stop processes when permitted.                                                                            |
| `toolchain`     | `testFind`, `testRun`, `testFailure`, `covRead`, `buildRun`, `lintCheck`, `lintFix`, `runtimeInspect`, `pkgInfo`, `pkgOutdated`, `pkgInstall`, `pkgAudit`, `monoGraph`, `taskList`, `taskCreate`, `taskRun`, `taskOutput`, `verifyGate`                                                              | Discover/run tests and tasks, inspect failures/coverage/builds/packages and available runtimes, lint, install/audit dependencies, inspect monorepo structure, and run verification gates.                                    |
| `debug`         | `dbgAttach`, `dbgBreak`, `dbgStep`, `dbgStack`, `dbgEval`, `logTail`, `stackParse`, `cpuProf`, `heapSnap`, `httpProbe`, `crashBundle`                                                                                                                                                                | Attach to supported debug targets, inspect and control execution, inspect logs/stacks, capture CPU/heap evidence, probe HTTP, and collect crash diagnostics.                                                                 |
| `browser`       | `chromeAgent`, `externalBrowser`                                                                                                                                                                                                                                                     | NinIDE has no built-in or custom browser. `externalBrowser` is the only web-browsing tool: it launches a real Chromium/Chrome/Edge browser window through Playwright (`BrowserSession`) and drives tabs, snapshots, clicks, typing, scrolling, waits, JavaScript evaluation and screenshots without any extension. The bundled NinIDE Browser Bridge extension and local WebSocket bridge (127.0.0.1:47823) remain optional; the extension ships with the built-in default port and token so it connects after install. `chromeAgent` launches official Playwright Chromium only for unpacked Chrome extension testing (`--load-extension`, falls back to installed Chrome), manifest static inspection and popup/content-script checks. Both follow Browser Protection settings. |
| `data`          | `dbSchema`, `dbQuery`, `dbExec`, `cfgQuery`, `cfgPatch`, `envCheck`, `apiCall`, `gqlCall`, `rxTest`, `cronNext`, `sshCheck`                                                                                                                                                                          | Inspect/query configured databases, patch supported configuration, validate environment, call APIs/GraphQL, test regular expressions, calculate cron runs, and check SSH connectivity. Write/execute operations are guarded. |
| `workflow`      | `planSet`, `planGet`, `submitPlan`, `taskSet`, `taskWrite`, `taskUpdate`, `taskComplete`, `taskCheck`, `todoList`, `askQuestions`, `switchAgent`, `projectSetupInfo`, `newWorkspace`, `vscodeApiDocs`, `artWrite`, `artRead`, `ckptSave`, `ckptDiff`, `ckptLoad`, `sessExport`, `sessFork`, `ctxPin`, `inspectContextBreakdown` | Clarify requests, manage plans/tasks, switch agent modes, inspect/setup workspaces, consult API docs, manage artifacts/checkpoints/sessions, pin context, and inspect session context breakdown. |
| `orchestration` | `codeRank`, `codebaseSearch`, `codeMode`, `terminalSearch`, `dtsLookup`, `skillRead`, `skillWrite`, `searchSubagent`, `executionSubagent`, `subRun`, `subWait`, `swarmRun`, `swarmWorktree`, `swarmMerge`, `ctxCompact`, `verifyGate`, `knowledgeManage`                                             | Search/rank code, run supported code-mode operations, inspect type declarations, read/write skills, delegate or coordinate agents, manage worktrees, compact context, verify work, and manage scoped knowledge.              |
| `web`           | `web_search`, `web_fetch`                                                                                                                                                                                                                                                                            | Search the web and retrieve pages when the web provider is configured and network access is allowed.                                                                                                                         |
| `memory`        | `memory`, `memoryResolveUri`, `memory_save`, `memory_recall`, `knowledgeManage`, `workspace_diagnostics`, `workspace_repomap`, `workspace_diagram`, `impactAnalysis`                                                                                                                                 | Read/write or resolve memory, recall scoped knowledge, inspect diagnostics, map workspace structure, render a workspace diagram, and analyze impact.                                                                         |

### 6.4 Dynamic Extensions and Internal APIs

Static pack coverage for built-in workflow, filesystem, AST, Brain-state, and
browser tools is reconciled as noted above. Runtime-dependent capabilities
include:

- Calendar tools when their profile extension and backing capability are
  installed: `calendar_list`, `calendar_create`, `calendar_update`,
  `calendar_remove`.
- MCP resource/prompt operations when MCP extensions register them:
  `mcpListResources`, `mcpReadResource`, `mcpListPrompts`, `mcpGetPrompt`,
  plus server-provided tools whose names use the `mcp` prefix.
- Profile/plugin extensions may register additional tools; their complete
  runtime names are not statically enumerable.
- Code Mode's single [`codeMode`](../src/app/code/electronMain/host/agent/brain/tools/codeModeTool.ts)
  tool exposes an internal workspace API rather than registering each
  operation as a separate model tool: `readFile`, `listDir`, `statFile`,
  `searchText`, `listFiles`, and `searchBrain`. These operations read/search
  workspace data through path-constrained helpers.

**Catalog reconciliation:** the previously identified workflow, filesystem
replacement, AST symbol-edit, Brain-state, and unified browser pack omissions
are fixed. Browser pack membership is sourced from the browser schema names,
and registry-to-pack tests cover the built-in tools. This resolves discovery
filters only; it does not install, activate, authorize, or guarantee runtime
availability. MCP and profile/plugin tools remain runtime-dependent and cannot
be exhaustively enumerated in a static file.

### 6.5 Tool Safety and Execution Boundaries

[`registerGuardedTool`](../src/app/code/electronMain/host/agent/tools/toolSafety.ts)
tools declare an access level: `readonly`, `write`, `exec`, `network`, or
`destructive`. The wrapper applies the configured permission, workspace/path,
risk, approval, timeout/cancellation, audit, and output handling appropriate
to that tool. High/critical operations use the risk and approval flow in
Section 7. Shell commands and extension-provided tools have their own runtime
guards; catalog visibility alone grants no authority.

Tools are not all equivalent to a built-in capability: browser protection can
block browser operations, MCP depends on connected servers, web requests depend
on provider/network availability, database tools depend on configured
connections, and language/debug tools depend on installed runtimes and target
processes. See Sections 9, 13, 16, and 17 for implementation and verification
status.

### File I/O scaling

- Code Mode no longer rejects files above a fixed byte size or limits a run to
  a fixed number of host-tool calls. Large reads can target `startLine` and
  `endLine`; directory listing is not cut off at a fixed entry count.
- Code Mode file discovery returns cursor pages. The 2,000-entry page ceiling
  is a transport chunk, not a total-workspace file quota; callers can continue
  until `hasMore` is false.
- `fsTree` has no hard depth or entry ceiling; the Brain selects optional
  traversal values. `presentFiles` accepts every requested path and computes
  SHA-256 incrementally, including for large files.
- Bulk replacement no longer applies fixed scan-file, total-scan-byte,
  changed-file, or replacement-text caps.
- Workspace confinement, sensitive-path shields, ignore rules, permission and
  approval gates, runtime/memory ceilings, regex execution guards, and model
  context/tool-output budgets remain. They protect safety and runtime
  stability; they do not impose a total file count or text-file size quota.
  Image inspection separately retains its 10 MiB decode safety ceiling and
  output resizing bound.

## 7. Pre-Execution Risk and Human Approval

The `PreExecutionRiskAnalyzer` runs before mutation tool execution. Risk levels:

- **Low:** normal read-safe or narrow edits.
- **Medium:** state/name/config mutations.
- **High:** moved, renamed or configuration-mutating operations; HTTP write methods, GraphQL mutations, database execution, process termination, Git pushes, and recognized deployment commands.
- **Critical:** delete/trash/reset, global/massive scope replacement, force pushes, system-destructive shell actions, or inputs the analyzer cannot inspect.

High and critical actions require the canonical structured `askQuestions` approval card. The tool call is blocked until explicit approval or cancellation.

## 8. Unified Concurrency and Budgeting

`UnifiedConcurrencyGovernor` is the shared lifecycle owner for:

- `batchTask`
- `subRun`
- `subWait`
- `swarmRun`
- `swarmWorktree`

It accounts for parent cancellation, active operations, resource-pressure concurrency and token usage. Worktree, batch and team runs share the same session-level resource constraints.

The Brain does not use a fixed per-session or per-run delegation-count quota.
Batch tasks queue when the resource-aware governor is at capacity and proceed
as slots become available; cancellation removes queued work. Parallel capacity
adapts to host CPU availability and memory pressure, and does not override
permissions, approvals, cancellation, loop protection, memory, or output
budgets. The advanced settings page no longer exposes a fixed subagent
concurrency cap.

Persistent PTY sessions accept a Brain-selected `waitMs` for each output poll,
bounded to 10 seconds per call. Reaching that polling interval does not stop
the terminal process: the Brain can read again while `exited` is false. This is
distinct from bounded one-shot commands, which retain execution watchdogs.

## 9. Universal LSP

Native standard JSON-RPC LSP support exists for:

- Python: Pyright or pylsp
- Go: gopls
- Rust: rust-analyzer
- TypeScript/JavaScript: typescript-language-server
- PHP: Intelephense or phpactor

Supported protocol operations include initialize, document open/close,
definition, references and rename workspaces. The stdio client now forwards
JSON-RPC notifications, including `textDocument/publishDiagnostics`, to
registered listeners (**TESTED** with a local fake stdio server). The IPC/editor
path does not yet consume those language-server diagnostics or expose semantic
requests end to end; the existing editor-facing diagnostics path is still
primarily TypeScript compiler/cached markers. Live language-server availability
depends on the executable being installed and is not guaranteed by the
protocol adapter alone.

## 10. Memory, Knowledge and Context

- Working memory tracks active files, edits, verification and recent failures.
- Observational memory consolidates repeated observations and context.
- Scoped memory isolates project/session knowledge.
- Project memory stores durable project instructions and facts.
- Knowledge service recalls semantic and keyword knowledge.
- History search/read retrieves prior session evidence.
- Context pins keep selected context across compaction.
- Window coherence coordinates state across workbench windows.

Durable working-memory notes reject restated duplicates by a normalized fingerprint before they are stored.

Known consolidation gap: working, observational, scoped and project memory still need stronger overlap/sync rules.

## 11. Security and Permissions

- Tool registry classifies readonly/write/exec capabilities.
- Execution scope supports Project Only and Full Desktop modes.
- Path checks block workspace escapes and protected data paths.
- Shell AST guards inspect destructive commands.
- Secret scrubber removes secrets before logs and model context.
- Skill contents are treated as untrusted; static skill review rejects
  symlinked or out-of-workspace `SKILL.md` files, and loaded instructions do
  not bypass ordinary tool permissions or approval gates.
- Permission prompts use the zero-timeout approval flow.
- High-risk mutations additionally use the pre-execution risk gate.
- Billing reserves and settles requests through canonical runtime policy.
- Tenant isolation is enforced for stored/session and subagent operations.

## 12. Chat, Cards and Markdown UI

The chat UI uses:

- Inline permission approval cards
- Inline structured question cards
- Unified tool/terminal cards
- Standard GitHub-flavored Markdown
- Mermaid Diagram/Code tabs
- Zoom/pan, SVG download, print and fullscreen controls

All workbench UI must use shared `--wb-*` tokens, `@app/ui-primitives`, shared dialogs and the VS Code-aligned workbench structure. No parallel card or page CSS system is allowed.

## 13. Browser, IDE, Notebook and Web

- Browser: official browser only. The former built-in `WebContentsView` browser and its custom CDP tooling were removed. `browser/` now contains only `settings.ts`, `ipc.ts`, and `external/`.
- Official browser agent: `browser/external/` launches a persistent real Chromium/Chrome/Edge browser through Playwright (`session.ts`, `actions.ts`, `pageScripts.ts`) and drives tabs, snapshots, clicks, typing, scrolling, waits, JS evaluation and screenshots without any extension. Browser settings store the official browser target and optional custom executable path in `agentHome/browser/settings.json`. The optional local WebSocket bridge (`bridgeServer.ts`, default port `47823` and built-in default token in `bridgeStore.ts`) still serves the bundled unpacked extension (`resources/extensions/ninide-browser-bridge`, structured as `src/background`, `src/popup`, `src/shared`, `test/`); the extension ships with the same built-in port and token and connects after install without manual setup. **IMPLEMENTED**; Playwright session/actions integration test, bridge handshake/roundtrip, extension manifest and removal of built-in browser tools are **TESTED**; live headed browser run inside the packaged app is **NOT RUNTIME VERIFIED**.
- IDE: active editor, selection and terminal-selection context.
- Notebook: summary, cell output, create, edit and run.
- Web: verified HTML/image extraction and web-only intent routing.
- Mermaid: strict Mermaid security level and inline SVG rendering.

## 14. Dynamic Scaling and Backpressure

Search and indexing no longer rely on fixed repository file-count, depth or node ceilings in canonical indexing paths. Work is controlled by:

- Heap usage and heap limit
- RSS
- External and array-buffer memory
- Managed cache budget
- Event-loop/IO latency
- Available CPU count
- Live fallback and disk verification

Critical pressure reduces workers and read batches; elevated pressure lowers concurrency and batch size; normal pressure uses host-available concurrency.

## 15. Hallucination and Evidence Discipline

The system cannot mathematically guarantee factual correctness. Existing safeguards include:

- No workspace search for casual turns
- Vague mutation clarification gate
- Retrieved content treated as untrusted evidence
- Successful web search/fetch results carry stable URL-derived source IDs, titles and retrieval timestamps in the turn's tool result
- Disk verification for search hits
- Tool receipts and verification records
- Loop/stuck detection
- Post-edit critic and goal judge
- Explicit uncertainty reporting

Final statements should distinguish observed evidence, inference and unverified
information. The before-settle hook reports observed tool calls, in-workspace
changed paths and structured verification status; it captures safe structured
commands for `testRun`, `buildRun`, `lintCheck` and `verifyGate`, redacting
recognized secrets before the receipt. It requires local citations for common
source-attribution phrases, checks the source list and applies the 14-word quote
product rule. Heuristic checks detect unsupported first-person file-change,
test, build and verification claims and request one bounded correction; after
one unsuccessful correction, a visible warning is emitted. These checks do
not semantically prove source entailment, detect every unsupported claim, or
guarantee runtime access to web tools.

## 16. Partial and Missing Capabilities

### Phase-zero source audit: terminal, scripts and generated tools

This audit is based on the implementation and tests below, not on the target
capability list in `task.md`. Runtime verification refers only to the current
development environment; it does not imply packaged-app verification.

| Capability                                         | Source and test evidence                                                                                                                                                                                                                                                                                                                                                            | Audited state and gap                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Terminal command execution                         | [`ptyTools.ts`](../src/app/code/electronMain/host/agent/tools/terminal/ptyTools.ts), [`ptyStore.ts`](../src/app/code/electronMain/host/agent/tools/terminal/ptyStore.ts), [`exec.ts`](../src/app/code/electronMain/host/agent/tools/toolchain/exec.ts), [`gitTerminalToolchainTools.test.ts`](../src/app/code/electronMain/host/agent/tools/test/gitTerminalToolchainTools.test.ts) | **IMPLEMENTED / TESTED:** guarded terminal and one-shot command paths return output and exit state. One-shot toolchain commands have bounded timeouts; the persistent PTY path is the continuation option for longer work.                                                                                                                                                                                                                                                                    |
| Persistent terminal and polling                    | [`ptyStore.ts`](../src/app/code/electronMain/host/agent/tools/terminal/ptyStore.ts), [`ptyTools.ts`](../src/app/code/electronMain/host/agent/tools/terminal/ptyTools.ts), [`outputDistiller.ts`](../src/app/code/electronMain/host/agent/tools/terminal/outputDistiller.ts), same terminal/toolchain test                                                                           | **IMPLEMENTED / TESTED:** sessions remain available across turns in the running process; `ptyRead` exposes `exited` and `exitCode`, and polling expiry does not terminate the process. Output is a rolling in-memory buffer, not persisted across app restarts. Poll delay is capped per call and output capture is bounded.                                                                                                                                                                  |
| Background processes, process inspection and ports | [`procTools.ts`](../src/app/code/electronMain/host/agent/tools/terminal/procTools.ts), [`gitTerminalToolchainTools.test.ts`](../src/app/code/electronMain/host/agent/tools/test/gitTerminalToolchainTools.test.ts)                                                                                                                                                                  | **IMPLEMENTED / TESTED:** background start/logs, process listing/termination, port checks and environment reads are registered as guarded tools. This is process-local management, not a durable job service.                                                                                                                                                                                                                                                                                 |
| Filesystem read/write/search/move                  | [`tools/fs/`](../src/app/code/electronMain/host/agent/tools/fs/), [`toolSafety.ts`](../src/app/code/electronMain/host/agent/tools/toolSafety.ts), [`filesystemConfinement.test.ts`](../src/app/code/electronMain/host/agent/tools/fs/test/filesystemConfinement.test.ts)                                                                                                            | **IMPLEMENTED / TESTED:** native filesystem tools cover these operations with shared path and safety checks. Prefer them over generated scripts for ordinary file tasks.                                                                                                                                                                                                                                                                                                                      |
| Node.js and Python detection                       | [`windowsSandbox.ts`](../src/app/code/electronMain/agentRuntime/windowsSandbox.ts), [`subprocessRuntime.ts`](../src/app/code/electronMain/agentRuntime/subprocessRuntime.ts), [`scriptSearchRunner.ts`](../src/app/code/electronMain/host/agent/search/scriptSearchRunner.ts), new [`runtime.ts`](../src/app/code/electronMain/host/agent/tools/toolchain/runtime.ts)               | **IMPLEMENTED / TESTED:** Windows sandbox setup discovers host executables and stages runtime files; the new guarded `runtimeInspect` reports the agent's active Node runtime and probes Node, Python, PowerShell and Bash found on the current PATH. It does not install runtimes or require a fixed runtime version. **NOT RUNTIME VERIFIED:** creating and running user-generated Python/Node scripts end to end.                                                                          |
| PowerShell and Bash                                | [`ptyStore.ts`](../src/app/code/electronMain/host/agent/tools/terminal/ptyStore.ts), [`ptyTools.ts`](../src/app/code/electronMain/host/agent/tools/terminal/ptyTools.ts), [`ptyStore.test.ts`](../src/app/code/electronMain/host/agent/tools/terminal/test/ptyStore.test.ts)                                                                                                        | **IMPLEMENTED / TESTED:** Windows shell selection now prefers an installed PowerShell executable, then falls back to the configured command processor; non-Windows defaults to the configured shell or Bash. The selection logic is unit-tested. **NOT RUNTIME VERIFIED:** packaged Windows PowerShell, Bash, and sandbox behavior.                                                                                                                                                           |
| Dynamic registration and discovery                 | [`toolSafety.ts`](../src/app/code/electronMain/host/agent/tools/toolSafety.ts), [`catalog.ts`](../src/app/code/electronMain/host/agent/tools/router/catalog.ts), [`toolSearch.ts`](../src/app/code/electronMain/host/agent/tools/router/toolSearch.ts), tool-search tests                                                                                                           | **IMPLEMENTED / TESTED:** extensions register through the existing guarded registry and registered tools are searchable/activatable through `toolSearch`; the runtime probe is included in the existing toolchain pack. This remains one registry and one safety wrapper.                                                                                                                                                                                                                     |
| Workspace technology evidence                      | [`technologyRegistry.ts`](../src/app/code/electronMain/host/agent/technology/technologyRegistry.ts), [`technologyTools.ts`](../src/app/code/electronMain/host/agent/technology/technologyTools.ts), [`technologyRegistry.test.ts`](../src/app/code/electronMain/host/agent/technology/test/technologyRegistry.test.ts)                                                              | **IMPLEMENTED / TESTED:** recursively summarizes actual file-extension evidence using the shared workspace ignore rules; it has no curated technology catalog and does not infer a framework or run detected executables. The canonical Brain interprets evidence using existing filesystem, search and runtime tools.                                                                                                                                                                        |
| Persistent generated-tool library                  | [`generatedToolLibrary.ts`](../src/app/code/electronMain/host/agent/tools/workflow/generatedToolLibrary.ts), [`generatedToolExecution.ts`](../src/app/code/electronMain/host/agent/tools/workflow/generatedToolExecution.ts), [`generatedToolManifest.ts`](../src/app/code/electronMain/host/agent/tools/workflow/generatedToolManifest.ts), generated-tool workflow tests          | **IMPLEMENTED / TESTED** for manifest/path/schema/hash validation and lifecycle gates. Creation cannot self-approve; syntax validation is separate from isolated JSON testing; approval and activation require interactive risk approval. Isolated execution uses the existing fail-closed sandbox, temporary staging, no network, bounded resources, and output validation. **NOT RUNTIME VERIFIED:** successful generated-code execution and persistence/reuse in the packaged Windows app. |
| Tool schema and runtime validation                 | [`toolSafety.ts`](../src/app/code/electronMain/host/agent/tools/toolSafety.ts), [`generatedToolManifest.ts`](../src/app/code/electronMain/host/agent/tools/workflow/generatedToolManifest.ts), [`generatedToolExecution.ts`](../src/app/code/electronMain/host/agent/tools/workflow/generatedToolExecution.ts)                                                                      | **IMPLEMENTED / TESTED** for guarded native tools and generated-tool manifest/input/output schema validation. This does not claim that every external extension or MCP tool follows the same schema conventions.                                                                                                                                                                                                                                                                              |
| Sandboxing and permissions                         | [`subprocessRuntime.ts`](../src/app/code/electronMain/agentRuntime/subprocessRuntime.ts), [`windowsSandbox.ts`](../src/app/code/electronMain/agentRuntime/windowsSandbox.ts), [`toolSafety.ts`](../src/app/code/electronMain/host/agent/tools/toolSafety.ts), risk/approval tests                                                                                                   | **IMPLEMENTED / TESTED with integration gaps:** PTY and script-search execution use the existing sandbox path, and guarded tools carry access levels into audit/approval handling. `runToolchainCommand` itself is a direct child-process runner, not a general isolated generated-script runtime; generated code must not be routed through it as a substitute for sandbox approval. Packaged OS isolation remains **NOT RUNTIME VERIFIED**.                                                 |
| Debugging and repair                               | [`debug/forensics.ts`](../src/app/code/electronMain/host/agent/tools/debug/forensics.ts), `testFailure`, legacy `evidenceFinalizer` and `generatedToolLibrary` modules (not present in the current tree)                                                       | **PARTIAL / TESTED:** native diagnostics and generated-tool version update/rollback, isolated retest, and reapproval gates exist. Automatic failure classification and autonomous repair are not implemented.                                                                                                                                                                                                                                                                                 |
| Multi-tool workflows                               | [`batchTaskTool.ts`](../src/app/code/electronMain/host/agent/tools/workflow/batchTaskTool.ts), task DAG and subagent orchestration, [`generatedToolLibrary.ts`](../src/app/code/electronMain/host/agent/tools/workflow/generatedToolLibrary.ts)                                                                                                                                     | **PARTIAL / TESTED:** native orchestration and a separate generated-tool lifecycle can be used together. Generated tools remain subject to explicit approval, sandboxing and the one canonical Brain/tool registry.                                                                                                                                                                                                                                                                           |

`runtimeInspect` launches only version probes for executables found by name on
the current PATH. The probe passes a reduced environment, bounds each child
process, reports missing/probe-failed runtimes explicitly, and never installs
or modifies a runtime. Its test asserts the active agent runtime and the shape
of each system-runtime result; it does not assert that optional runtimes are
installed on every test machine.

### Partial

- Live model intent and ambiguity quality; runtime verification remains provider/model dependent.
- Pre-execution coverage is strong for destructive/broad operations but not every future mutation type.
- TS/JS AST is deep; all language-server paths are not yet end-to-end wired.
- Subagent budget enforcement uses a shared governor but needs packaged stress verification.
- Memory overlap and tenant edge cases need further consolidation.
- Browser, LSP and print flows need packaged Electron smoke testing.
- LSP notifications are forwarded by the stdio adapter, but diagnostics and
  semantic requests are not integrated through the editor/IPC path.
- Evidence receipts include safe command records for supported toolchain paths;
  source-attribution and action-claim checks remain heuristic, not semantic.
- Skill invocation restrictions and product filters are enforced, but forked
  execution and per-skill tool permissions are unavailable.
- Cross-model second-opinion oracle asks for a different configured model
  (`preferDistinctModel`); with a single model it falls back to that model.
- Automatic task-complexity model routing is implemented through one shared scorer
  (`brain/routing/complexityRouter.ts`) used by both the main-turn auto router
  (`bridges/agentModelRoutingBridge.ts`) and Brain auxiliary calls; only models that
  the provider catalog reports as available can be chosen.
- Prompt-cache lifecycle metrics are incomplete.
- Autonomous self-evolution is intentionally not implemented.
- Cloud execution has no implementation in the current tree; it is not connected to a worker or cloud provider.
- Autonomous script creation/execution can use existing filesystem and terminal tools, but there is no dedicated end-to-end generated-script lifecycle, persistent generated-tool library, manifest approval/validation, or generated-tool rollback.

### Missing or Not Proven

- Guaranteed semantic certainty for arbitrary natural-language requests
- Pre-mutation critic for every possible external side effect
- Universal LSP-backed editing for every language: `lspDefinition`, `lspReferences`,
  and `lspRename` call configured stdio language servers (TypeScript/JavaScript,
  Python, PHP, Go, Rust). TypeScript was runtime verified with a live server outside
  the app; Python, PHP, Go, Rust and the packaged app are not tested yet
- Autonomous patch-and-verify self-evolution
- Million-file packaged desktop runtime benchmarks
- Semantic proof that every source-derived claim is supported and cited
- Exact commands for every verification path and universal action-claim blocking

### Roadmap Reconciliation

The following existing foundations are to be extended, not replaced: the
canonical `BrainAgentController` and processor pipeline; task DAG, plan
approval and durable goals; existing memory and knowledge stores; adaptive
Search Brain; subagent, swarm and worktree orchestration with
`UnifiedConcurrencyGovernor`; guarded tool registry and dynamic discovery;
verification-evidence classifier; skill discovery and
`SKILL.md` reader; risk analyzer and structured approval; current LSP adapters;
and persistent PTY/background-process support.

| Workstream                             | Existing foundation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Missing work and status                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cloud execution                        | No cloud execution contract module exists in the current tree (an earlier link to `cloudExecution.ts` was stale and was removed). **NOT IMPLEMENTED.**                                                                                                                                                                                                                                                                                                                                                                     | **BLOCKED BY EXTERNAL INFRASTRUCTURE / NOT RUNTIME VERIFIED:** no concrete provider adapter, remote worker, workspace provisioning, or launch path exists in the reviewed implementation. A live authenticated lifecycle, durable recovery, and desktop-shutdown-independent run require an authorized provider and worker backend; do not simulate these locally or claim deployment. |
| Evidence finalization                  | `tools/guard/verificationEvidence.ts` and `tools/guard/postEditVerify.ts` classify verification evidence for dedicated checks and workspace shell/execution commands. Legacy `evidenceFinalizer` citation and action-claim checks are not present in the current tree. **PARTIAL / TESTED** for verification classification.                                                                                                                                                                                                               | **PLANNED / NOT PROVEN:** semantic source-to-claim entailment; exact commands for every verification path; universal completion gating; comprehensive unsupported-action detection; packaged runtime evidence integrity. Heuristics are not a correctness guarantee.                                                                                                                   |
| Skills integration                     | Skills load through the pi SDK skill loader (`host/piResources/skills.ts`), which honors `disable-model-invocation`; `skillRead` (`subagents/orchestration/knowledge.ts`) lists and reads `SKILL.md` from `.agents/skills`, the user skill root and the product skills directory. Product metadata filtering, `context: fork` rejection, untrusted framing, hash provenance and symlink rejection are not present in the current tree. **PARTIAL.**                                                                                                                                                                                                                              | **PLANNED / NOT PROVEN:** product metadata enforcement, `context: fork` rejection, untrusted framing and hash provenance, isolated fork execution, per-skill tool permission allowlists, cryptographic trust/signature validation, and end-to-end execution controls.                                                                                            |
| Tool discovery and catalog             | Runtime tool registry, mode filters, `toolSearch`, built-in static packs, and dynamic extension/MCP discovery exist. The documented built-in workflow, filesystem, AST, Brain-state, and browser pack omissions are fixed and registry-to-pack tested. **IMPLEMENTED / TESTED** for built-ins.                                                                                                                                                                                                                                                                                               | **PARTIAL:** MCP and profile/plugin extensions remain runtime-dependent and cannot be exhaustively represented by static packs. Continue testing discovery against newly registered built-ins; do not duplicate registered tool implementations.                                                                                                                                       |
| Runtime inspection and shell selection | [`runtime.ts`](../src/app/code/electronMain/host/agent/tools/toolchain/runtime.ts) adds the guarded `runtimeInspect` tool; [`ptyStore.ts`](../src/app/code/electronMain/host/agent/tools/terminal/ptyStore.ts) prefers an available PowerShell on Windows and preserves configured-shell fallbacks. **IMPLEMENTED / TESTED** by the focused toolchain/terminal tests.                                                                                                                                                                                                                        | **PLANNED / NOT RUNTIME VERIFIED:** end-to-end generated Python/Node/PowerShell/Bash scripts, packaged Windows terminal and sandbox execution, and runtime-specific repair/reuse. The probe reports what exists; it does not install or prescribe a version.                                                                                                                           |
| Generated executable tools             | [`generatedToolLibrary.ts`](../src/app/code/electronMain/host/agent/tools/workflow/generatedToolLibrary.ts), [`generatedToolExecution.ts`](../src/app/code/electronMain/host/agent/tools/workflow/generatedToolExecution.ts), [`generatedToolManifest.ts`](../src/app/code/electronMain/host/agent/tools/workflow/generatedToolManifest.ts) provide guarded persistent manifests, isolated tests, interactive approval, hash/schema checks, activation, output validation, updates, rollback, and dynamic guarded registration. **IMPLEMENTED / TESTED** for lifecycle gates and validation. | **NOT RUNTIME VERIFIED:** generated script execution, packaged Windows sandbox behavior and cross-session reuse need an environment where the fail-closed sandbox can run. Do not bypass sandbox failure to make execution succeed.                                                                                                                                                    |
| Technology intelligence                | [`technologyRegistry.ts`](../src/app/code/electronMain/host/agent/technology/technologyRegistry.ts) and [`technologyTools.ts`](../src/app/code/electronMain/host/agent/technology/technologyTools.ts) report generic workspace file evidence without a hard-coded technology catalog. **IMPLEMENTED / TESTED** for recursive evidence collection and ignore behavior.                                                                                                                                                                                                                        | **PARTIAL:** file evidence is not a semantic framework/runtime diagnosis. The single canonical Brain must inspect relevant files and select existing tools; use `runtimeInspect` for version probes of supported common runtimes.                                                                                                                                                      |
| Language intelligence                  | LSP adapters exist for Python, Go, Rust, TypeScript/JavaScript, and PHP; stdio JSON-RPC notifications are now forwarded and unit-tested. **PARTIAL / TESTED**; live server availability depends on installed executables.                                                                                                                                                                                                                                                                                                                                                                    | **PLANNED / NOT RUNTIME VERIFIED:** integrate diagnostics notifications and semantic requests through editor/IPC and code-edit workflows; improve installation detection; add Java, C#, C/C++, and other languages only when reliable binaries and end-to-end tests are available.                                                                                                     |
| Advanced intelligence                  | Search, memory, critic, task completion, and model adapter foundations exist. The task completion scorer now fails closed on scorer exceptions, but is not a universal completion gate. **PARTIAL / TESTED.**                                                                                                                                                                                                                                                                                                                                                                                | **PLANNED / NOT PROVEN:** automatic fast/editor/reasoning model selection; task-complexity routing; cross-model second opinion; memory synchronization and contradiction resolution; universal pre-mutation critic; autonomous patch-and-verify; universal evidence-backed completion enforcement; prompt-cache lifecycle metrics; packaged million-file runtime benchmarks.           |

### Roadmap Execution Rule

Use this reference together with current source and tests as the capability
matrix. Re-audit each item before implementation and classify it as implemented
and tested, implemented but not fully integrated, partial, present but
runtime-unavailable, missing, or blocked by external infrastructure. Preserve
completed behavior and prioritize actual missing or incompletely integrated
capabilities. Continue on the existing canonical Brain, task orchestration,
tool registry and security boundaries; do not restart the program or create
parallel architectures. Update status only after the relevant integration and
verification evidence exists.

## 17. Verification Status

### Runtime Verification Distinctions

Do not treat these as equivalent:

- A provider-neutral interface is not a connected cloud provider.
- A running local PTY is not a durable remote worker.
- A checkpoint is not necessarily a complete, recoverable task.
- An installed LSP adapter is not proof that its language server is running.
- A registered tool is not necessarily active in every Brain mode or authorized.
- A unit-tested feature is not automatically verified in the packaged Electron runtime.
- A synthetic million-file benchmark is not proof of production scalability.

- **TESTED:** Code Mode reads a file larger than 256 KiB by line range, lists
  more than 500 entries, paginates file discovery, and completes more than 40
  host calls within runtime budgets. Bulk replacement updates a 300 KiB file
  with replacement content larger than 4 KiB. File presentation hashes more
  than 20 paths, including a file larger than 16 MiB; directory trees include
  over 1,000 entries and depths beyond the former ceiling.
- **TESTED:** Search adaptive evaluation, stuck detectors, clarification gate, risk analyzer, LSP matching, concurrency governor, tool routing and Mermaid UI tests.
- **TESTED:** Evidence citation/source-list checks, attribution-local citation checks, quote limits, safe command receipts with secret redaction, unsupported action-claim correction, and bounded receipt behavior.
- **TESTED:** Skill model-invocation disable, fork-context rejection, product-scope filtering, untrusted provenance labeling, and built-in tool-pack coverage.
- **TESTED:** LSP stdio JSON-RPC `publishDiagnostics` notification forwarding using a local fake server; this does not prove a real language server or editor integration.
- **TESTED:** Focused terminal/runtime checks: 2 test files, 5 tests passed; PowerShell-first shell selection, fallback behavior, terminal polling, and `runtimeInspect` result shape/current agent runtime.
- **TESTED:** Updated workspace-evidence, generated-tool validation/lifecycle, risk, terminal, and workflow batch: 7 test files, 18 tests passed. Toolchain registration/runtime integration: 1 file, 3 tests passed.
- **TESTED:** Copilot-compatible scoped instruction and skill discovery: 2 files, 8 tests passed.
- **NOT IMPLEMENTED:** Workspace `.agent.md` role profile discovery and untrusted role-prompt framing (an earlier note that claimed these were tested did not match the code and was removed).
- **TESTED:** Workspace/global prompt-file import, argument hints, and slash invocation expansion: 2 files, 6 tests passed.
- **TESTED:** Root and Electron app TypeScript checks.
- **TESTED:** The current focused Brain/tool/LSP batch: 7 test files, 27 tests passed; root `tsc --noEmit` passed.
- **NOT RUNTIME VERIFIED:** Live provider ambiguity behavior; connected cloud provider/worker, cloud workspace provisioning, and desktop-shutdown-independent runs; real LSP binaries; OS print dialog; million-file workspace; packaged sandbox smoke test.
- **NOT RUNTIME VERIFIED:** Packaged Windows PowerShell selection, Python/Node script creation and execution, Bash on supported systems, generated-tool sandbox execution/persistence/approval/rollback, and tool reuse across app sessions.
- **PARTIAL:** Evidence finalization is unit-tested but not runtime-verified against the packaged Electron app or a live web provider; semantic entailment is not established.
- **PARTIAL:** Skill metadata controls are unit-tested; isolated skill execution and per-skill tool permissions are not implemented.
- **PARTIAL:** LSP notification forwarding is unit-tested; diagnostics and semantic requests are not wired through the editor/IPC path.
- **PARTIAL:** Cloud contract preflight is unit-tested only. It checks that an approval receipt reference is present; it does not authenticate that approval or provide a security boundary by itself. No provider, cloud workspace, or launch path is wired.
- **PLANNED:** vec0/HNSW knowledge retrieval and autonomous safe evolution require separate approval.

## 18. Historical and Legal Summary

- Historical audit and skeleton reports are retained as context only, not as current architecture proof.
- The archived Microsoft Copilot Chat MIT snapshot (package version 0.44.0; no commit metadata was present locally) was used only to compare capability behavior. No upstream source code was copied or vendored.
- Open-source adaptations require license and provenance review.
- Apache-2.0 and MIT adaptations must preserve notices.
- GPL code must not be imported into Ninsor.
- Third-party licenses are recorded in the project legal/notice system.

## 19. Canonical Source Order

1. Repository `AGENTS.md` and `.agents/AGENTS.md`
2. Project map and user preferences
3. Existing implementation and tests
4. This consolidated reference
5. Historical reports, only for context

## 20. Mandatory Coding & Repository Discipline

All agents and contributors modifying any layer of NinIDE MUST strictly enforce:

1. **Official-First Zero Custom Code:** Always use official installed packages and platform/editor APIs (`@earendil-works/pi-coding-agent`, `monaco-editor`, `@radix-ui/*`, `lru-cache`, `fflate`, `jsonc-parser`, `jsonrepair`, `proper-lockfile`, `lodash`, Node/Electron/React APIs). Avoid custom/hand-rolled code wherever an official library or API exists.
2. **Modular Process Folders Over Oversized Files (`<= 800` LOC):** Never create monolithic files of `800`, `900`, `1,000`, or `2,000+` lines. Split distinct workflow/process steps into dedicated folders with small, single-purpose TypeScript modules connected via ES/TS imports. `scripts/checkArchitecture.ts` enforces the `800`-line limit repo-wide (`src/` and `packages/`).
3. **Zero Leftover Temporary Test Files:** Delete any temporary scripts, debug probes, or fixtures created during testing immediately after verification completes. Permanent tests live strictly inside `test/` subfolders.
