# NinIDE Unified Brain — A–Z Research, Integration & Evolution Architecture

> **Document Status:** Master Canonical Brain Governance, Architecture & Evolution Specification  
> **Master Index:** See [`docs/README.md`](./README.md) for the repository-wide documentation hierarchy.  
> **Core Architectural Invariant:** **Multiple intelligence sources. One unified Ninsor Brain. One canonical architecture. Continuous verified improvement.**  
> **Scope Notice:** This document synthesizes verified repository source files, existing documentation, local `.dev/` external agent repositories, and prior P0 / Brain Integration (Checkpoint A, B1, B2) findings. Unverified claims and unvendored external agents (e.g., OpenCode) are explicitly marked rather than assumed (`IMPLEMENTED` / `TESTED` / `RUNTIME VERIFIED` / `NOT TESTED` / `PLANNED`).

---

## 0. Core Vision, Governance Rules, Priorities & Decision Framework (Non-Negotiable)

### 0.1 Core Vision & Creative Intelligence Mandate
Ninsor is being built as **ONE unified, creative, continuously evolving AI intelligence** — NOT a fixed chatbot, NOT a static tool bag, NOT a collection of disconnected open-source agents, and NOT multiple competing Brain architectures.

**Central Principle:** Ninsor must prioritize understanding, reasoning, creativity, adaptability, and continuous capability evolution over memorized task execution:
1. Understand unfamiliar problems, analyze context and constraints, and explore multiple approaches.
2. Research existing documentation, source code, and open-source agent architectures when needed, combining compatible verified ideas into stronger solutions.
3. Select/combine tools, execute, verify outcomes, identify capability gaps, propose/test improvements in isolated worktrees, and integrate verified improvements under human approval and security/privacy/billing/licensing boundaries.

Required integrated intelligence pillars: **Reasoning**, **Research**, **Coding** (symbol-aware, evidence-based), **Planning** (adaptive replanning), **Memory** (durable vs. temporary, isolated, conflict-free), **Tool**, **Multi-Agent Coordination**, **Reflection & Evaluation** (root-cause dissection), and **Controlled Self-Evolution** (never unrestricted self-modification).

### 0.2 Self-Evolving Brain Development Cycle (Permanent Target — `PLANNED` / `PARTIAL`)
```text
OBSERVE → UNDERSTAND → IDENTIFY CAPABILITY GAPS → RESEARCH → COMPARE → DESIGN
  → PLAN → IMPLEMENT IN ISOLATION → TEST → EVALUATE → REQUEST APPROVAL WHEN REQUIRED
  → INTEGRATE → MONITOR → LEARN
```
This cycle must use Ninsor's canonical Brain, Tool Registry, Memory, Workflow, Policy, and Evaluation infrastructure — never disconnected scripts or duplicate Brain subsystems.

### 0.3 Architectural Governance — 12 Absolute Rules
1. **Preserve Canonical Architecture:** Inspect the existing architecture before designing any new subsystem.
2. **No Duplicate Responsibilities:** Never create a parallel system for a responsibility with an existing canonical owner.
3. **No Blind Feature Development:** Every capability must solve a demonstrated problem or documented strategic requirement.
4. **No Unnecessary Development:** Never add features merely because they are technically interesting.
5. **Evidence-Based Implementation:** Never claim a feature works without tests or runtime evidence.
6. **Security Is Non-Negotiable:** Never weaken sandboxing, permissions, secret scrubbing, tenant isolation, privacy, or billing controls.
7. **Human Approval:** Require explicit human approval for security-critical policy changes, risky self-modifications, and sensitive permission changes.
8. **Licensing & Provenance:** Review licenses before adopting external code; preserve notices; never copy GPL code (e.g., `src/serena/`) into MIT Ninsor.
9. **Compatibility:** Protect existing users, sessions, workspaces, settings, persisted data, and migrations.
10. **Test Before Integration:** No unverified capability may be treated as integrated.
11. **No False Completion:** Explicitly distinguish `IMPLEMENTED`, `TESTED`, `RUNTIME VERIFIED`, `NOT TESTED`, and `PLANNED`.
12. **Documentation Matches Reality:** Never document a planned capability as implemented.
13. **Official-First Zero Custom Code:** Always search for and use official installed packages and SDK/platform APIs (`@earendil-works/pi-coding-agent`, `@earendil-works/pi-ai`, `monaco-editor`, `lru-cache`, `fflate`, `jsonc-parser`, `jsonrepair`, `proper-lockfile`, Node/Electron/React official APIs); write custom code only where no official solution exists.
14. **Strict Modularity (`<= 800` LOC Gate):** Never create `800–2000+` line monolithic files. Group processes into clean folders of small, single-responsibility TypeScript modules wired through ES/TS imports (`scripts/checkArchitecture.ts` enforces `<= 800` LOC across `src/` and `packages/`).
15. **Clean Post-Test Workspace:** Delete every temporary file, test script, or fixture created during testing immediately after verification passes; permanent tests belong exclusively inside dedicated `test/` subfolders.

### 0.4 Strategic Development Priorities & 10-Question Decision Framework
Priority order (direction, not permission to implement everything at once):
**A. Canonical Brain Integrity** -> **B. Intelligence Quality** -> **C. Learning & Memory** -> **D. Multi-Agent Coordination** -> **E. Self-Evolution** -> **F. Reliability & Security** *(never sacrifice reliability or security to accelerate features)*.

Before implementing any new Brain or Tool capability, answer all 10 questions:
1. What problem does this solve? 2. Does Ninsor already have it? 3. Which existing subsystem owns it? 4. Can the existing implementation be extended? 5. Is there a better open-source approach? 6. What evidence supports it? 7. Does it introduce duplicate architecture? 8. What are its security/privacy implications? 9. What tests prove it works? 10. What measurable improvement results?
If an improvement cannot be justified, **do not implement it**.

---

## 1. Executive Architecture Overview

NinIDE is an Electron + TypeScript desktop AI development environment organized along VS Code-aligned layers under `src/app/` and workspace packages under `packages/`. Its runtime Brain lives in the Electron Main Agent Host (`src/app/code/electronMain/host/agent/brain/`), anchored by `BrainAgentController` (`src/app/code/electronMain/host/agent/brain/controller/agentController.ts`) and wired into the Pi coding-agent runtime (`@earendil-works/pi-coding-agent` / `@earendil-works/pi-agent-core`).

### Non-Negotiable Architecture Rule: One Unified Brain

External open-source AI agents—**Mastra**, **DeerFlow**, **Hermes Agent**, **Serena**, **OpenHands Software Agent SDK**, and **OpenCode**—are **research and capability sources**, never separate runtime Brains inside NinIDE.

| Strictly Prohibited | Required Canonical Approach |
|---|---|
| Creating a separate Serena Brain, Hermes Brain, or DeerFlow Brain | Evaluate external intelligence and fold accepted capabilities into NinIDE's existing `BrainAgentController` and modular subsystems |
| Parallel `ProcessorRunner` pipelines per external agent | Register processors in the single ordered pipeline inside `agentController.ts` |
| Duplicate tools or competing memory stores for the same job | Maintain one canonical implementation and one canonical store per responsibility |
| Blindly importing external frameworks or GPL-licensed code | Re-implement or adapt permissively licensed designs into TypeScript inside `src/app/` with full security, privacy, and billing parity |

---

## 2. Existing NinIDE Brain Architecture (20-Area Audit)

The table below maps all 20 architectural areas from the actual codebase (`src/app/code/electronMain/` and `src/app/platform/agent/common/brainTypes.ts`), distinguishing verified existing implementations from genuine gaps.

| # | Area | Verified Existing Implementation (Source Paths) | Current Status & Genuine Gaps |
|---|---|---|---|
| 1 | **Main Agent** | `mainAgent/agentHost.ts`, `agentModel.ts`, `agentPrompt.ts`, `composition/buildAgentHostFacade.ts`, `composition/initPipeline.ts`, `composition/initSession.ts` | **Exists.** Pi-backed host facade with IPC lifecycle; needs continued consolidation of legacy/B3+ surfaces. |
| 2 | **Brain Controller** | `brain/controller/agentController.ts` (`BrainAgentController`), `brain/index.ts` (`initBrainHost`), `brain/runtimeStore.ts` | **Exists.** Single canonical coordinator registering 14 ordered `BrainProcessor` modules and lifecycle hooks (`onBeforeAgentStart`, `onAgentSettled`, `onSessionFork`). |
| 3 | **Reasoning & Planning** | `brain/workflows/planWorkflow.ts` (`PlanApprovalManager`), `brain/controller/planApproval.ts` (`PlanApprovalBridge`), `brain/processors/clarifierGate.ts`, `tools/workflow/planTasks.ts`, `tools/workflow/flow.ts` (`askQuestions`, `switchAgent`) | **Exists.** Supports structured plan proposal, user approval, `plan` mode gating (`modePolicy.ts`), and `askQuestions`. **Gap:** No cross-model second-opinion consultation (`ask_oracle` / `tom_consult` pattern). |
| 4 | **Task Graph & Workflow** | `brain/workflows/taskGraph.ts` (`TaskGraphStore`, `validateTaskDag`), `brain/workflows/workflowEngine.ts` (`DurableWorkflow`), `brain/processors/taskProcessor.ts`, `brain/continuity/taskNotes.ts`, `tools/workflow/batchTaskTool.ts` | **Exists.** UI `TasksPanel` / `SessionTasksPanel` and Brain share one task projection: `taskManage` and `planSet` both sync into `TaskCatalog` via `syncSessionTasksFromTool` (`handleSessionEvent.ts`). |
| 5 | **Memory & Observational Memory** | `brain/memory/observationalMemory.ts` (`ObservationalMemoryEngine`), `brain/memory/workingMemory.ts` (`WorkingMemoryManager`), `brain/memory/memoryProcessor.ts`, `brain/memory/reflectionJob.ts`, `electronMain/memory/memoryStore.ts`, `electronMain/memory/scopedMemory.ts`, `tools/workflow/projectMemories.ts` | **Exists.** Multi-tier OM + Working Memory + Scoped Memory + `.ninide` project memories. **Gap:** Unify overlap/sync rules across `WorkingMemoryManager`, `scopedMemory.ts`, and `projectMemories.ts` (B3+ scope). |
| 6 | **Semantic Recall & Knowledge** | `brain/memory/knowledgeService.ts` (`KnowledgeService`), `brain/memory/semanticRecall.ts`, `tools/memory.ts`, `tools/workflow/continuityTools.ts` (`historySearch`, `historyRead`) | **Exists.** Legacy `hermesTools.ts` (`sessionSearch`, `kanbanManage`) is not present in the current tree. |
| 7 | **Context Management & Compaction** | `brain/memory/contextPin.ts` (`ContextPinStore`, `createContextPinProcessor`, `computeContextBreakdown`), `tools/workflow/checkpoints.ts` (`ctxPin`), `brain/memory/compactionWatchdog.ts`, `brain/memory/windowCoherence.ts`, `brain/processors/outputBudget.ts`, `context/promptBuilder.ts`, `mainAgent/ninideCompactionSettings.ts` | **Exists (B2 Consolidated).** Canonical pin store at `<workspace>/.ninide/workflow/pins.json` with atomic writes, symlink escape checks, and processor injection. |
| 8 | **Goal Judge & Critic Gate** | `brain/goal/goalStore.ts` (`DurableGoalStore`), `brain/goal/goalActivity.ts`, `brain/goal/goalJudge.ts` (`GoalJudgeRunner`), `brain/evals/criticGate.ts` (`CriticGateEvaluator`), `brain/evals/taskCompletion.ts`, `brain/evals/multiPerspective.ts` (`MultiPerspectiveReviewer`), `brain/evals/strategyPlaybook.ts` | **Exists.** Runs completion scorers -> Goal Judge -> Critic Gate -> Strategy Playbook on `onAgentSettled`. **Gap:** Pre-execution risk/critic gate before high-impact tool actions (OpenHands `SecurityAnalysisEvent` / `CriticMixin` style) is only partial. |
| 9 | **Tool Registry & Execution** | `tools/toolSafety.ts` (`TOOL_SAFETY_MAP`, `registerGuardedTool`, `getToolAccessLevel`), `tools/router/catalog.ts` (`DOMAIN_PACKS`), `tools/router/toolSearch.ts`, `brain/tools/codeModeTool.ts` | **Exists (B1/B2 Audited).** Static safety classification, parallel/exclusive resource locks (`resourceLocks.ts`), output truncation, and audit logging. **Gap:** Dynamic tool declaration narrowing per turn (`narrow_declared_tools` in DeerFlow) is not yet enforced in the model request layer. |
| 10 | **AST & Code Intelligence** | `tools/ast/` (`index.ts`, `outline.ts`, `refactor.ts`, `symbolEdit.ts`, `symbols.ts`, `program.ts`), `tools/repomapTools.ts`, `context/codebaseIndexer.ts` | **Exists.** TypeScript Compiler API tools (`astOutline`, `astDef`, `astRefs`, `astCalls`, `astFnBody`, `astImports`, `astDeadCode`, `astTypecheck`, `astRenamePreview`, `astRename`, `codeFormat`, `astReplaceSymbolBody`, `astInsertBeforeSymbol`, `astInsertAfterSymbol`, `workspaceSymbols`), multi-language Tree-sitter fallback inside `astOutline`/`astFnBody` (`codebaseParser.ts`), and language-server tools `lspDiagnostics`, `lspDefinition`, `lspReferences`, `lspRename`. Scope-aware read access extends authorized `Full Access`/`system` lookups cleanly; **Gap:** packaged app and external language server runtime availability remain environment-dependent. |
| 11 | **Filesystem & Terminal Intelligence** | `tools/fs/` (`inspect.ts`, `mutate.ts`, `bulkEdit.ts`, `archive.ts`, `vision.ts`, `paths.ts`, `scopedPaths.ts`, `editHealing.ts`, `autoFormat.ts`), `tools/terminal/` (`ptyStore.ts`, `ptyTools.ts`, `procTools.ts`, `outputDistiller.ts`, `terminalQuickFix.ts`), `tools/guard/shellAstGuard.ts` | **Exists & Unit-Tested.** 15 FS tools + MSYS/Windows drive path normalization + scope-aware external `Full Access`/`system` search & read (`@vscode/ripgrep` fallback, SSH override preservation) + PTY/process tools (`terminal:attachAgentPty` bridge into bottom `TerminalViewHost`) + non-deadlocking `shellAstGuard`. |
| 12 | **Subagent Orchestration** | `subagents/` (`browser/`, `execution/`, `search/`, `orchestration/`), `brain/controller/forkedSubagent.ts`, `brain/controller/delegationLedger.ts`, `brain/controller/backgroundTasks.ts`, `brain/controller/doorbellCoordinator.ts`, `tools/workflow/batchTaskTool.ts`, `tools/workflow/runStatusTool.ts` | **Exists.** Forked subagents, wave-based `batchTask`, swarm worktrees/merge, and `DelegationLedger`. `subRun` and `swarmRun` now run through the canonical `executeBatchTaskDag` path with `DelegationLedger` depth checks and cancellation. **Gap:** unified budget enforcement and packaged runtime verification remain. |
| 13 | **Official Browser Agent** | `electronMain/browser/` (`settings.ts`, `ipc.ts`, `external/` Playwright session/actions + optional bridge), `subagents/browser/` (`external*`, `extension*`), `tools/browser/` | **Exists.** Official browser only: `externalBrowser` launches a persistent real Chromium/Chrome/Edge browser through Playwright (no extension required); the bundled Browser Bridge extension with built-in default port/token remains optional; `chromeAgent` covers official Playwright Chromium for unpacked-extension testing. No built-in or custom browser. |
| 14 | **Model Routing & Selection** | `providers/modelPolicy.ts`, `providers/failoverPolicy.ts` (`ProviderCircuitBreaker`, `classifyPromptFailure`), `providers/serverCatalog.ts`, `providers/presets.ts`, `providers/deepseek/`, `brain/modelAdapter.ts` | **Exists.** Circuit breaker, failure classification (`abort`, `context_overflow`, `transient_provider`, `fatal`), and Pi `ModelRuntime` integration. **Exists:** one complexity scorer (`brain/routing/complexityRouter.ts`) drives both the main-turn auto router (`bridges/agentModelRoutingBridge.ts`) and Brain auxiliary calls (title, critic, goal judge, memory) with `speed`/`balanced`/`quality` plus reasoning effort; the cross-model oracle requests a distinct configured model (`preferDistinctModel`); stuck loops emit a `corrective_nudge` notice to the chat. **Gap:** per-provider prompt-cache lifecycle tracking. |
| 15 | **Privacy & Secret Protection** | `tools/guard/secretScrubber.ts`, `tools/guard/fileContextGuard.ts`, `mainAgent/core/agentRuntimeConfig.ts`, `mainAgent/core/privacyAndBilling.test.ts` | **Exists.** Secret scrubbing and local-only mode enforcement; verified under P0 security closure. |
| 16 | **Security & Sandbox** | `deepseek/windowsSandbox.ts`, `permissions/hookPermission.ts`, `permissions/workbenchScope.ts`, `security/workbenchScope.ts`, `casdoor/casdoorAuthPolicy.ts`, `tools/guard/shellAstGuard.ts`, `tools/fs/paths.ts` | **Exists.** Windows Restricted Token / Job Object launcher, `Project Only` vs. `Full Desktop` execution scope, NTFS path/symlink validation, and Casdoor tenant policy. |
| 17 | **Billing & Runtime Policies** | `mainAgent/core/billingPolicy.ts`, `mainAgent/core/agentRuntimePolicy.ts`, `casdoor/casdoorResourceCredits.ts`, `casdoor/casdoorResourcePolicy.ts`, `casdoor/casdoorResourceStore.ts` | **Exists.** Pre-request reserve, settlement, local-only bypass rules, and duplicate settlement guards. |
| 18 | **Recovery, Error Handling & Continuity** | `brain/processors/danglingToolRepair.ts`, `brain/processors/finishRecovery.ts`, `brain/processors/stuckDetector.ts`, `brain/processors/escapeDrift.ts`, `brain/processors/tripWire.ts`, `brain/processors/expectedReply.ts`, `sessions/rewindSnapshot.ts`, `composition/sessionCrashGuard.ts` | **Exists.** Repairs dangling tool calls, handles abnormal finish reasons, detects stuck loops, and normalizes escaped snippets / `Retry-After` headers. |
| 19 | **Testing & Self-Validation** | Vitest suites across `brain/*.test.ts`, `brain/*/*.test.ts`, `tools/*.test.ts`, `tools/guard/*.test.ts`, `tools/tests/*.test.ts`, `mainAgent/core/*.test.ts`, `providers/*.test.ts`, `deepseek/windowsSandbox.test.ts` | **Exists.** Strong unit/parity/security regression suites; missing automated end-to-end packaged Windows sandbox smoke test in CI. |
| 20 | **Brain Evolution Capabilities** | `tools/workflow/skillReviewTool.ts` (`reviewSkillPackage`), `brain/evals/strategyPlaybook.ts`, `brain/memory/reflectionJob.ts` | **Partial.** Static skill-package security review and strategy playbooks exist; automated self-improvement / isolated patch-and-verify loop is **not yet implemented** (Section 15). |

### Documentation vs. Code Discrepancies Found During Inspection

2. **`docs/architecture.md` (Duplicated Line):** Lines 56–57 repeat the exact same `└── audit/ automation/ ...` line twice inside the `electronMain/` tree diagram.
3. **Current docs set:** only `docs/NINIDE.md`, `docs/README.md`, `docs/UNIFIED_BRAIN_A_TO_Z.md`, and `docs/architecture.md` exist. Legacy links to `docs/chatAndAgentSystem.md`, `docs/uiRules.md`, and `docs/audit.md` were removed from the index.
4. **Prior Integration State (Resolved in B1/B2):** `askClarification` (`clarificationTool.ts`) and `pinContext`/`unpinContext` previously duplicated `askQuestions` (`flow.ts`) and `ctxPin` (`checkpoints.ts`). Both duplicates were removed in Checkpoint B2.

---

## 3. Existing Tools and Capabilities Inventory

Verified directly against exact snapshot tests (`dataWorkflowOrchestration.test.ts`, `safetyFsAstTools.test.ts`) and `tools/router/catalog.ts`:

- **Workflow & Continuity Pack (`ninIDEFlowTools` — 34 canonical tools):**
  `artRead`, `artWrite`, `askQuestions`, `batchTask`, `ckptDiff`, `ckptLoad`, `ckptSave`, `ctxPin`, `historyRead`, `historySearch`, `inspectContextBreakdown`, `inspectRunStatus`, `kanbanManage`, `listUploadedFiles`, `multiPerspectiveReview`, `newWorkspace`, `planGet`, `planSet`, `presentFiles`, `projectMemoryDelete`, `projectMemoryEdit`, `projectMemoryList`, `projectMemoryRead`, `projectMemoryWrite`, `projectOnboard`, `projectSetupInfo`, `reviewSkillPackage`, `sessExport`, `sessFork`, `sessionSearch`, `switchAgent`, `taskNote`, `taskSet`, `vscodeApiDocs`.
- **Filesystem & Vision Pack (`ninIDEFsTools` — 15 canonical tools):**
  `compareFiles`, `dirCreate`, `docRead`, `fsCopy`, `fsDiff`, `fsHash`, `fsMove`, `fsRenameBatch`, `fsReplaceInFiles`, `fsStat`, `fsTrash`, `fsTree`, `viewImage`, `zipCreate`, `zipExtract`.
- **AST & Code Intelligence Pack (`ninIDEAstTools` — 19 canonical tools):**
  `astCalls`, `astDeadCode`, `astDef`, `astFnBody`, `astImports`, `astInsertAfterSymbol`, `astInsertBeforeSymbol`, `astOutline`, `astRefs`, `astRename`, `astRenamePreview`, `astReplaceSymbolBody`, `astTypecheck`, `codeFormat`, `lspDefinition`, `lspDiagnostics`, `lspReferences`, `lspRename`, `workspaceSymbols`.
- **Orchestration & Knowledge Pack (`ninIDEOrchTools` — 11 canonical tools):**
  `codeRank`, `ctxCompact`, `dtsLookup`, `skillRead`, `skillWrite`, `subRun`, `subWait`, `swarmMerge`, `swarmRun`, `swarmWorktree`, `verifyGate`.
- **Additional Domain Packs (`tools/router/catalog.ts` & `tools/`):**
  - Core Pi / Edit / Web / Memory: `read`, `grep`, `find`, `ls`, `write`, `edit`, `multiEdit`, `bash`, `powershell`, `apply_patch`, `web_search`, `web_fetch`, `memory`, `memory_save`, `memory_recall`, `memoryResolveUri`, `knowledgeManage`, `toolSearch`, `todoList`, `codeMode`.
  - Git (`tools/git/`), Terminal (`tools/terminal/`), Toolchain (`tools/toolchain/`), Debug (`tools/debug/`), Data (`tools/data/`), Notebook (`tools/notebook/`), IDE (`tools/ide/`), Browser (`tools/browser/`: `externalBrowser`, `chromeAgent`), Subagent Runners (`searchSubagent`, `executionSubagent`).
- **Ordered Brain Processor Pipeline (`BrainAgentController` in `brain/controller/agentController.ts`):**
  1. `createInputSanitizerProcessor()`
  2. `createDanglingToolRepairProcessor()`
  3. `createToolOutputBudgetProcessor()` (OpenHands-style observation masking on settled turns, stale `app-turn-context` folding, and bounded tool output caps)
  4. `createContextPinProcessor(this.contextPins)`
  5. `createTaskNotesProcessor(this.taskNotes)`
  6. `createClarifierAndImpactGateProcessor()`
  7. `createPlaybookRecallProcessor(this.playbooks)`
  8. `createSemanticRecallProcessor(this.knowledge)`
  9. `createExpectedReplyProcessor(this.expectedReplies)`
  10. `createGoalStateProcessor(this.goalStore)`
  11. `createTaskStateProcessor(this.taskGraph)`
  12. `createStuckDetectorProcessor({ goalStore, taskGraph })`
  13. `createObservationalMemoryProcessor(observationalMemory, workingMemory, knowledge)`
  14. `createFinishRecoveryProcessor()`

- **Judgement model role:** post-settle critic critique and the durable goal judge call the model with the `coordinator` role and `low` reasoning effort, so verification review does not run on the lightweight `fast` tier. Session titling and memory reflection stay on `fast`.
- **Language handling (OpenHands pattern):** Rather than injecting brittle language wordlists or per-turn language tags, the model processes the user's native language directly via its multilingual alignment (`promptComposer.ts` static rule + OpenHands-style cache-stable `SystemPromptEvent`). `classifyTurnIntent` and `assessPromptClarityAndImpact` handle structural turn-intent pruning across English, Bengali, and Banglish without altering model reasoning or injecting language tokens.

---

## 4. External Agent Research (Source-Grounded A–Z)

### 4.1 Mastra (`.dev/mastra-main`)
- **License:** Apache-2.0 for core (`LICENSE.md`); commercial license for any `ee/` directories (e.g., `@mastra/core/auth/ee`).
- **Architecture Inspected:** Processor pipeline (`ProcessInput`, `ProcessInputStep`, `ProcessOutputStep`, `ProcessOutputResult`), `TripWire` aborts/retries, Observational Memory & Working Memory, `DurableWorkflow`, `SignalLane`, `Critic` / `Scorer` evaluators.
- **NinIDE Status:** Already forms the architectural spine of `src/app/code/electronMain/host/agent/brain/` (core Apache-2.0 patterns adapted cleanly; no `ee/` code used).

### 4.2 DeerFlow (`.dev/deer-flow-main`)
- **License:** MIT License (`LICENSE`, ByteDance Ltd. / DeerFlow Authors).
- **Inspected Files:**
  - `backend/packages/harness/deerflow/agents/lead_agent/agent.py`: LangGraph lead-agent factory with ordered middleware stack (`ClarificationMiddleware`, `LoopDetectionMiddleware`, `MemoryMiddleware`, `ModelContentCompatibilityMiddleware`, `ModelLengthFinishReasonMiddleware`, `SafetyFinishReasonMiddleware`, `SubagentLimitMiddleware`, `DeerFlowSummarizationMiddleware`, `TitleMiddleware`, `TodoMiddleware`, `TokenUsageMiddleware`, `ViewImageMiddleware`), per-turn tool declaration narrowing (`layer_one_outcome`, `narrow_declared_tools`, `verify_declared_tool_view`), and `apply_tool_authorization`.
  - `backend/packages/harness/deerflow/tools/builtins/` (`batch_task_tool.py`, `clarification_tool.py`, `inspect_run_status_tool.py`, `list_uploaded_files_tool.py`, `present_file_tool.py`, `review_skill_package_tool.py`).
  - `backend/packages/harness/deerflow/agents/memory/backends/deermem/` (eviction, markdown storage, relevance scoring).
- **Strengths & Limitations:** Strong middleware discipline, run-artifact/skill-review tooling, and per-turn tool-view verification. Built around Python/LangGraph state graphs, which cannot be imported directly into NinIDE's Node/TypeScript host.
- **Already Integrated vs. Remaining:** `taskNote`, `historySearch`/`Read`, `presentFiles`, `inspectRunStatus`, `listUploadedFiles`, `reviewSkillPackage`, `batchTask`, `danglingToolRepair`, `outputBudget`, `inputSanitizer`, `finishRecovery`, and `DelegationLedger` are already ported. Duplicate `askClarification` was removed in B2 in favor of `askQuestions`. **Remaining useful ideas:** `narrow_declared_tools` / `verify_declared_tool_view` and `ModelContentCompatibilityMiddleware` normalization.

### 4.3 Hermes Agent (`.dev/hermes-agent-main`)
- **License:** MIT License (`LICENSE`, Nous Research).
- **Inspected Files:**
  - `agent/` (`auxiliary_fallback_recovery.py`, `auxiliary_rate_limit_backoff.py`, `auxiliary_stream_watchdog.py`, `anthropic_thinking_replay.py`, `prompt_cache_lifecycle/`, `checkpoint_manager.py`, `context_pin.py`, `context_breakdown.py`).
  - `tools/` (`session_search_tool.py`, `kanban_tools.py`, `browser_url_policy.py`, `approval.py`).
- **Strengths & Limitations:** Battle-tested provider resilience (stream watchdogs, rate-limit backoff, thinking-block replay sanitization across Anthropic/OpenAI), prompt-cache lifecycle awareness, and context inspection. Multi-bot gateway / Telegram-Discord relay features are outside NinIDE's desktop IDE scope.
- **Already Integrated vs. Remaining:** `ContextPinStore` + `computeContextBreakdown`, `MultiPerspectiveReviewer`, `escapeDrift`, `sessionSearch`, `kanbanManage` are already integrated (`pinContext`/`unpinContext` duplicates removed in B2). **Remaining useful ideas:** stream watchdog (`auxiliary_stream_watchdog.py`) and thinking-block replay sanitization (`anthropic_thinking_replay.py`) inside NinIDE's `providers/` layer.

### 4.4 Serena (`.dev/serena-main`)
- **License:** **Dual per-component license (`LICENSE`):** `src/solidlsp` is **MIT**; `src/serena` application code is **GPL-3.0-or-later** (`# SPDX-License-Identifier: GPL-3.0-or-later` verified in `src/serena/agent.py`).
- **Inspected Files:** `src/serena/agent.py`, `src/serena/tools/` (`symbol_tools.py`, `file_tools.py`, `memory_tools.py`, `workflow_tools.py`, `cmd_tools.py`, `jetbrains_tools.py`, `repl_tools.py`), `src/solidlsp/`.
- **Strengths & Limitations:** Semantic symbol-level editing (`replace_symbol_body`, `insert_before_symbol`, `insert_after_symbol`), project onboarding, and project-scoped Markdown memories. **Critical Constraint:** `src/serena/` is GPL-3.0-or-later and MUST NOT be copied into MIT-licensed NinIDE.
- **Already Integrated vs. Remaining:** NinIDE independently implemented TypeScript equivalents in `tools/ast/symbolEdit.ts`, `tools/fs/bulkEdit.ts`, and `tools/workflow/projectMemories.ts`. **Remaining useful idea:** Multi-language LSP symbol editing via NinIDE's existing `electronMain/lsp/serverManager.ts` (design inspired by MIT-licensed `solidlsp` concepts, implemented natively in TypeScript).

### 4.5 OpenHands Software Agent SDK (`.dev/software-agent-sdk-main`)
- **License:** MIT License (`LICENSE`, OpenHands contributors).
- **Inspected Files:**
  - `openhands-sdk/openhands/sdk/agent/agent.py`, `critic_mixin.py`, `parallel_executor.py`, `response_dispatch.py`, `utils.py` (`fix_malformed_tool_arguments`).
  - `openhands-sdk/openhands/sdk/conversation/` (`stuck_detector.py`, `resource_lock_manager.py`, `secret_registry.py`, `cancellation.py`).
  - `openhands-sdk/openhands/sdk/security/` (`analyzer.py`, `risk.py`) and `context/condenser/`.
  - `openhands-tools/openhands/tools/` (`ask_oracle/`, `tom_consult/`, `terminal/timeout_policy.py`, `apply_patch/`, `task_tracker/`).
- **Strengths & Limitations:** Clean MIT-licensed primitives for: (1) malformed JSON tool-argument repair (`fix_malformed_tool_arguments`), (2) pre-execution security risk scoring (`SecurityAnalysisEvent` / `analyzer.py`), (3) second-opinion / Theory-of-Mind consultation (`ask_oracle`, `tom_consult`), and (4) terminal adaptive timeout policy (`timeout_policy.py`).

### 4.6 OpenCode
- **Local Verification Status:** **Not vendored in `.dev/`.** No source files were inspected in this session. All OpenCode capabilities remain **`NEEDS MORE RESEARCH`** until its repository and license are explicitly inspected.

---

## 5. Capability Comparison Matrix

| External Agent | Capability | Existing NinIDE Equivalent | Gap | Proposed Improvement | Canonical Integration Location | License | Status |
|---|---|---|---|---|---|---|---|
| **Mastra** | Ordered Brain processor pipeline & `TripWire` | `BrainAgentController`, `ProcessorRunner`, `TripWire` | Complete core pipeline | Maintain single ordered pipeline | `host/agent/brain/controller/agentController.ts` | Apache-2.0 (core) | **ALREADY EXISTS** |
| **Mastra** | Observational & Working Memory + Reflection | `ObservationalMemoryEngine`, `WorkingMemoryManager`, `reflectionJob.ts` | Sync/overlap rules with `projectMemories.ts` | Document & enforce canonical write/read boundaries | `host/agent/brain/memory/` | Apache-2.0 | **IMPROVE EXISTING** |
| **DeerFlow** | `ask_clarification` tool | `askQuestions` (`tools/workflow/flow.ts`) | Was duplicated by `clarificationTool.ts` | Duplicate removed in B2; keep `askQuestions` | `host/agent/tools/workflow/flow.ts` | MIT | **DUPLICATE — REJECT** |
| **DeerFlow** | Per-turn declared tool narrowing (`narrow_declared_tools`) | Static `coreToolsForMode` (`tools/router/catalog.ts`) | Dynamic turn-level pruning missing | Add turn-scoped tool declaration narrowing + verification | `host/agent/tools/router/catalog.ts` & `brain/controller/modePolicy.ts` | MIT | **ADAPT** |
| **DeerFlow** | `batch_task`, `present_files`, `review_skill_package`, `inspect_run_status`, `list_uploaded_files` | `batchTaskTool.ts`, `presentFilesTool.ts`, `skillReviewTool.ts`, `runStatusTool.ts`, `uploadedFilesTool.ts` | Needs unified concurrency/budget caps with `subRun`/`swarmRun` | Align budget & cancellation propagation across orchestrators | `host/agent/tools/workflow/` & `subagents/orchestration/` | MIT | **IMPROVE EXISTING** |
| **DeerFlow** | `ModelContentCompatibilityMiddleware` | `modelAdapter.ts`, `danglingToolRepair.ts` | Multi-provider thinking/tool-part normalization gaps | Add provider-safe content block normalization | `host/agent/providers/` & `brain/processors/` | MIT | **ADAPT** |
| **Hermes** | `pin_context` / `unpin_context` tools | `ctxPin` (`checkpoints.ts`) + `ContextPinStore` | Duplicate tools removed in B2; canonical store wired | Keep `ctxPin` + `<workspace>/.ninide/workflow/pins.json` | `tools/workflow/checkpoints.ts` & `brain/memory/contextPin.ts` | MIT | **DUPLICATE — REJECT** |
| **Hermes** | `auxiliary_stream_watchdog` & `anthropic_thinking_replay` | `providers/failoverPolicy.ts` | No mid-stream stall watchdog or thinking-replay scrubber | Add stream stall timeout + thinking-signature replay filter | `host/agent/providers/failoverPolicy.ts` | MIT | **ADAPT** |
| **Hermes** | Multi-platform Bot Gateway (`bots/`, `gateway/`) | Desktop Electron IPC | Out of scope for desktop IDE | Do not import bot relays | N/A | MIT | **UNSAFE — REJECT** (Attack surface) |
| **Serena** | `src/serena/` GPL-3.0-or-later codebase | Independent TS `symbolEdit.ts`, `bulkEdit.ts`, `projectMemories.ts` | Non-TS LSP symbol editing | Never copy GPL code; optionally extend `electronMain/lsp/serverManager.ts` using MIT `solidlsp` design | `electronMain/lsp/` & `host/agent/tools/ast/` | **GPL-3.0-or-later** (`serena`) / **MIT** (`solidlsp`) | **LICENSE BLOCKED** (for `src/serena/` code) |
| **OpenHands SDK** | `fix_malformed_tool_arguments` | `danglingToolRepair.ts` (handles missing results, not malformed JSON args) | Malformed JSON arg recovery missing | Add deterministic JSON repair pre-dispatch | `host/agent/brain/processors/danglingToolRepair.ts` | MIT | **ADAPT** |
| **OpenHands SDK** | `SecurityAnalysisEvent` / pre-exec risk analyzer | `toolSafety.ts` + `hookPermission.ts` + `shellAstGuard.ts` | Static map + shell AST only; no unified risk score | Feed risk metadata into permission & audit events | `host/agent/tools/toolSafety.ts` & `permissions/hookPermission.ts` | MIT | **ADAPT** |
| **OpenHands SDK** | `ask_oracle` / `tom_consult` (second-opinion model consult) | `multiPerspectiveReview` (`evals/multiPerspective.ts`) | `MultiPerspectiveReviewer` is post-hoc/heuristic; no live oracle tool | Optional read-only oracle helper wired through `billingPolicy` & `localOnlyMode` | `host/agent/brain/evals/multiPerspective.ts` | MIT | **ADAPT** |
| **OpenHands SDK** | `terminal/timeout_policy.py` | `tools/terminal/` (`ptyTools.ts`, `outputDistiller.ts`) | Fixed/manual timeouts | Adaptive command timeout & idle-output detection | `host/agent/tools/terminal/ptyTools.ts` | MIT | **ADAPT** |
| **OpenCode** | Agent loop, tools, TUI/provider patterns | NinIDE `host/agent/` | Not locally inspected | Inspect repo & license before any decision | TBD | Unknown (uninspected) | **NEEDS MORE RESEARCH** |

---

## 6. Duplicate and Missing Capability Analysis

### Resolved Duplicates (Checkpoint B1 & B2)
- `askClarification` (`clarificationTool.ts`) -> **Removed**; canonical path is `askQuestions` (`flow.ts`).
- `pinContext` / `unpinContext` -> **Removed**; canonical path is `ctxPin` (`checkpoints.ts`) + `ContextPinStore` (`contextPin.ts`) backed by `<workspace>/.ninide/workflow/pins.json`.

### Remaining Overlaps to Consolidate in B3+
1. **Task State Surfaces:** `taskManage` (`TaskGraphStore`), `planSet`, and `taskNote` (`continuityTools.ts`) overlap in tracking work items. Both `taskManage` and `planSet` results now sync into the UI `TaskCatalog`; deeper store consolidation is still planned.
2. **Memory Surfaces:** `ObservationalMemoryEngine` / `WorkingMemoryManager`, `electronMain/memory/scopedMemory.ts`, `tools/memory.ts`, and `tools/workflow/projectMemories.ts` must have non-overlapping ownership rules (see Section 10).
3. **Subagent / Batch Orchestrators:** `subRun`, `swarmRun`, and `batchTask` share `DelegationLedger` limits, `AbortSignal` cancellation, and billing/local-only checks through `executeBatchTaskDag` (implemented, unit-tested; runtime verification pending).

### Genuinely Missing High-Value Capabilities
1. Malformed tool-argument JSON repair before tool execution.
2. Mid-stream stall watchdog & provider thinking-block replay normalization.
3. Turn-scoped dynamic tool-declaration narrowing (`narrow_declared_tools`).
4. Fail-closed `sessionSearch` tenant enforcement when `tenantId` is missing.
5. Multi-language LSP symbol editing via `electronMain/lsp/serverManager.ts`.
6. Controlled, test-gated self-evolution workflow (Section 15).

---

## 7. Unified Brain Architecture

```text
User Input / IPC (agentBridge.ts -> mainAgent/agentHost.ts)
  │
  ▼
BrainAgentController (brain/controller/agentController.ts)
  ├── Security & Privacy Gate: hookPermission.ts + workbenchScope.ts + billingPolicy.ts + secretScrubber.ts
  ├── Context & Memory Layer:
  │     ├── ObservationalMemoryEngine + WorkingMemoryManager + KnowledgeService
  │     ├── ContextPinStore (<workspace>/.ninide/workflow/pins.json)
  │     └── TaskNotesStore + HistoryArchiveStore
  ├── Ordered ProcessorRunner (14 canonical processors):
  │     InputSanitizer -> DanglingToolRepair -> OutputBudget -> ContextPin -> TaskNotes
  │     -> ClarifierGate -> PlaybookRecall -> SemanticRecall -> ExpectedReply
  │     -> GoalState -> TaskState -> StuckDetector -> ObservationalMemory -> FinishRecovery
  ├── Model Routing & Resilience:
  │     Pi ModelRuntime + modelPolicy.ts + failoverPolicy.ts (CircuitBreaker) + deepseek/
  ├── Tool Execution Layer:
  │     TOOL_SAFETY_MAP + registerGuardedTool + resourceLocks.ts + windowsSandbox.ts
  ├── Subagent & Workflow Layer:
  │     ForkedSubagentCoordinator + DelegationLedger + search/execution/browser subagents
  └── Settlement & Evaluation (onAgentSettled):
        TaskCompletionEvaluator -> GoalJudgeRunner -> CriticGateEvaluator -> StrategyPlaybookService
```

---

## 8. Canonical Module Ownership

| Responsibility | Canonical Owner (Single Source of Truth) |
|---|---|
| Brain lifecycle & processor ordering | `src/app/code/electronMain/host/agent/brain/controller/agentController.ts` |
| Goal persistence & autonomous continuation | `brain/goal/goalStore.ts`, `brain/goal/goalJudge.ts` |
| Task DAG & workflow durability | `brain/workflows/taskGraph.ts`, `brain/workflows/workflowEngine.ts` |
| Plan approval | `brain/workflows/planWorkflow.ts`, `brain/controller/planApproval.ts` |
| Observational & working memory | `brain/memory/observationalMemory.ts`, `brain/memory/workingMemory.ts` |
| Context pinning | `brain/memory/contextPin.ts` + `tools/workflow/checkpoints.ts` (`ctxPin`) |
| Knowledge & semantic recall | `brain/memory/knowledgeService.ts`, `brain/memory/semanticRecall.ts` |
| Interactive user clarification | `tools/workflow/flow.ts` (`askQuestions`) + `permissions/hookPermission.ts` |
| Tool classification & locking | `tools/toolSafety.ts`, `mainAgent/core/resourceLocks.ts` |
| Model policy, local-only & billing | `mainAgent/core/billingPolicy.ts`, `providers/modelPolicy.ts`, `providers/failoverPolicy.ts` |
| Windows process & NTFS isolation | `deepseek/windowsSandbox.ts`, `tools/fs/paths.ts`, `permissions/workbenchScope.ts` |
| Audit & observability | `audit/auditLog.ts`, `brain/observability/spanTracer.ts` |

---

## 9. Tool Integration Strategy

1. **No Direct External Tool Drops:** Every capability is implemented natively in TypeScript under `host/agent/tools/<domain>/` and registered via `registerGuardedTool` with an explicit `TOOL_SAFETY_MAP` entry (`readonly` | `write` | `exec` | `network` | `destructive`).
2. **Router & Mode Alignment:** Every tool must be placed in `DOMAIN_PACKS` (`tools/router/catalog.ts`), indexed in `toolSearch.ts`, and filtered by `modePolicy.ts` (`agent`, `plan`, `debug`, `ask`).
3. **Exact Snapshot Discipline:** Every tool pack (`ninIDEFlowTools`, `ninIDEFsTools`, `ninIDEAstTools`, `ninIDEOrchTools`) must maintain exact sorted tool-list tests (`dataWorkflowOrchestration.test.ts`, `safetyFsAstTools.test.ts`) with zero duplicate names across packs.
4. **Workspace & Lock Parity:** Write/AST/bulk tools must use `resolveToolPath` / `isWithinRoot` and `ResourceLockManager`.

---

## 10. Memory and Context Strategy

1. **Tiered Canonical Memory:**
   - **Short-term / Turn-level:** `WorkingMemoryManager` + `TaskNotesStore` (scratch notes).
   - **Compaction-immune Workspace Invariants:** `ContextPinStore` at `<workspace>/.ninide/workflow/pins.json` (`MAX_PINNED_ITEMS = 12`, `MAX_PINNED_CHARS = 2000`, atomic writes, symlink confinement).
   - **Long-term Session Compression:** `ObservationalMemoryEngine` + `reflectionJob.ts` + `compactionWatchdog.ts`.
   - **Cross-session Knowledge:** `KnowledgeService` + `semanticRecall.ts` + `projectMemories.ts` (workspace-scoped `.ninide/memories/`).
2. **Strict Isolation:** Every memory and transcript search (`sessionSearch`, `historySearch`, `projectMemory*`) must enforce both workspace confinement and active Casdoor tenant isolation (`tenantId`), failing closed when tenant metadata is absent under an active tenant context.
3. **Untrusted Input Guard:** Project files and tool outputs entering memory or prompts pass through `createInputSanitizerProcessor` and `secretScrubber.ts`.

---

## 11. Model Intelligence and Routing Strategy

1. **Pi Runtime Mandate:** Per `.agents/AGENTS.md`, all provider/model/auth operations MUST go through `@earendil-works/pi-coding-agent` (`ModelRuntime`, `AuthStorage`, `ModelRegistry`), never hand-rolled `auth.json`/`models.json` code.
2. **Policy & Billing First:** Every model invocation—Main Agent, Goal Judge, Critic Gate, Observational Memory, Subagents, Browser Agent, and any future Oracle helper—must pass `enforceEnterpriseModelPolicy` (`billingPolicy.ts`) and `localOnlyMode` checks before network dispatch.
3. **Resilience Roadmap:** Extend `providers/failoverPolicy.ts` (`ProviderCircuitBreaker`, `classifyPromptFailure`) with Hermes-inspired stream stall watchdogs and provider-specific thinking-block replay sanitization.

---

## 12. Subagent and Orchestration Strategy

1. **Shared Runtime Spine:** All child sessions (`searchSubagent`, `executionSubagent`, `externalBrowser`, `chromeAgent`, `subRun`, `swarmRun`, `batchTask`) run on `subagents/common/runtime.ts` + `session.ts` with guaranteed cleanup (`finalizeChildAgentSession`).
2. **Unified Governance:** `DelegationLedger` tracks active/total spawns, recursion depth, token/credit budgets, and `AbortSignal` propagation across all orchestrators.
3. **Worktree Safety:** Swarm/parallel writers (`swarmWorktree`, `swarmMerge`) must use isolated git worktrees and never mutate shared workspace state without lock parity.

---

## 13. Security and Privacy Requirements

All Brain and tool integrations must preserve NinIDE's P0 security invariants:
- **Workspace Confinement:** `resolveToolPath` + `isWithinRoot` + `realpathSync` symlink/junction checks on every filesystem, memory, pin, and session-search path.
- **Windows Sandbox & Execution Scope:** Respect `Project Only` vs. `Full Desktop` (`hookPermission.ts`), `shellAstGuard.ts`, and `windowsSandbox.ts` Restricted Token / Job Object isolation.
- **Local-Only & Secret Scrubbing:** When `localOnlyMode` is active, block all non-local providers across every route; apply `secretScrubber.ts` to tool outputs, excerpts, and logs.
- **Billing & Tenant Integrity:** Reserve/settle credits atomically with duplicate-settlement prevention (`casdoorResourceCredits.ts`); enforce active Casdoor tenant boundaries.

---

## 14. License and Attribution Requirements

| Source | Verified License | NinIDE Integration Rule |
|---|---|---|
| **Mastra** (`.dev/mastra-main`) | Apache-2.0 (`ee/` is commercial) | Apache-2.0 core patterns allowed with attribution; **never** use `ee/` code. |
| **DeerFlow** (`.dev/deer-flow-main`) | MIT License | Permitted with ByteDance copyright/MIT notice preserved in adapted files. |
| **Hermes Agent** (`.dev/hermes-agent-main`) | MIT License | Permitted with Nous Research copyright/MIT notice preserved in adapted files. |
| **OpenHands SDK** (`.dev/software-agent-sdk-main`) | MIT License | Permitted with OpenHands contributors MIT notice preserved in adapted files. |
| **Serena** (`.dev/serena-main`) | **GPL-3.0-or-later** (`src/serena/`), **MIT** (`src/solidlsp/`) | **Strictly prohibited** to copy `src/serena/` code into MIT NinIDE. Only clean-room TS implementations or MIT `solidlsp` design concepts allowed. |
| **OpenCode** | Unverified (not in `.dev/`) | **Blocked** pending license and source audit. |

All third-party attributions must also be reflected in `docs/notices.md` and file-level license headers per `.agents/AGENTS.md`.

---

## 15. Self-Development and Evolution Strategy

To allow NinIDE's internal engineering workflow to safely evolve its own Brain in the future (strictly as an internal, user-approved development workflow—not an autonomous unguarded daemon):

1. **Architecture Self-Indexing:** Read `docs/README.md`, `docs/architecture.md`, `docs/UNIFIED_BRAIN_A_TO_Z.md`, `brain/index.ts`, and `tools/router/catalog.ts` to build a live module map.
2. **Gap Detection:** Compare failing evals (`evalHarness.test.ts`), `StrategyPlaybookService` outcomes, and stuck-detector traces against capability targets.
3. **External Research:** Inspect `.dev/` or approved OSS repos, checking `LICENSE` before reading implementation details.
4. **Comparison & Proposal:** Produce a comparison row against existing NinIDE canonical owners; reject duplicates and license/security conflicts.
5. **Isolated Worktree Branching:** Create an isolated git worktree (`tools/git/worktrees.ts`)—never edit the running production build in place.
6. **Clean-Room Module Authoring:** Implement or extend only within canonical `src/app/code/electronMain/host/agent/` modules.
7. **Automated Test Authoring:** Add unit, parity, and adversarial security tests before requesting review.
8. **Security & Policy Verification:** Run `secretScrubber.test.ts`, `shellAstGuard.test.ts`, `securityPrivacyMcp.test.ts`, `privacyAndBilling.test.ts`, and `windowsSandbox.test.ts`.
9. **Full Gate Validation:** Run `pnpm.cmd run typecheck`, ESLint, Vitest regression suites, and `pnpm.cmd run build`.
10. **Human-in-the-Loop Approval:** Present diff, test counts, license check, and risk summary via `askQuestions` / plan approval; **never** merge or overwrite production without explicit user approval.
11. **Hard Prohibitions:** Self-modification must **never** weaken `toolSafety.ts`, `hookPermission.ts`, `windowsSandbox.ts`, `billingPolicy.ts`, `localOnlyMode`, or `secretScrubber.ts`.

---

## 16. A–Z Implementation Roadmap (Plan Only — Do Not Auto-Execute)

| Phase | Objectives | Relevant Existing Files | Proposed Changes | Dependencies | Risks | Acceptance Criteria & Required Tests |
|---|---|---|---|---|---|---|
| **A. Brain Audit** | Map all 20 Brain/tool/security areas & docs | `brain/index.ts`, `agentController.ts`, `docs/` | Completed in this document & `BRAIN_INTEGRATION_AUDIT.md` | None | Stale docs | Verified inventory against actual source |
| **B. External Research** | Source-level audit of `.dev/` + OpenCode | `.dev/{deer-flow,hermes-agent,serena,software-agent-sdk,mastra}-main` | Inspect remaining OpenHands/Hermes modules + OpenCode repo | OpenCode checkout | License misread | Verified file paths & license matrix |
| **C. Gap & Comparison** | Finalize adopt/adapt/reject decisions | Section 5 Matrix | Lock canonical owners before coding | Phase B | Scope creep | Zero unowned or duplicate targets |
| **D. Consolidation (B1–B3+)** | Remove duplicates; unify task/memory projections | `taskGraph.ts`, `planTasks.ts`, `projectMemories.ts`, `toolSafety.ts` | Unify task & memory ownership | Phase C | Regressing UI `TasksPanel` | Exact tool snapshots + `dataWorkflowOrchestration.test.ts` |
| **E. Missing Capabilities** | Add JSON arg repair, stream watchdog, tool narrowing, LSP symbols | `danglingToolRepair.ts`, `failoverPolicy.ts`, `router/catalog.ts`, `lsp/serverManager.ts` | Implement MIT-adapted TypeScript helpers in canonical modules | Phase D | Provider regressions | New unit tests in `brain/processors/`, `providers/`, `tools/ast/` |
| **F. Security & Runtime Hardening** | Pre-exec risk scoring & unified subagent budgets | `toolSafety.ts`, `hookPermission.ts`, `delegationLedger.ts`, `billingPolicy.ts` | Wire risk metadata & unified budget/abort caps | Phase E | Approval fatigue / lockups | `securityPrivacyMcp.test.ts`, `privacyAndBilling.test.ts`, `windowsSandbox.test.ts` |
| **G. Integration & Regression** | Full cross-subsystem validation | `tools/tests/*.test.ts`, `package.json` | Run full Vitest, typecheck, ESLint, `build`, packaged Windows smoke test | Phase F | Long build/test times | 0 errors across typecheck, ESLint, Vitest, `pnpm.cmd run build` |
| **H. Self-Evolution Workflow** | Controlled worktree-isolated Brain evolution pipeline | `tools/git/worktrees.ts`, `evals/`, `tools/workflow/skillReviewTool.ts` | Build gated internal proposal -> worktree -> test -> approval flow | Phase G | Unintended self-edits | Approval gate + security-invariant tests pass |

---

## 17. Testing and Acceptance Criteria

Every Brain or tool integration phase is accepted **only** when all of the following pass after the final edit:
1. **TypeScript Typecheck:** `pnpm.cmd run typecheck` exits `0`.
2. **ESLint:** `npx.cmd eslint` on all modified files exits `0` with `0` errors.
3. **Unit, Parity & Snapshot Suites:** `serenaHermesParity.test.ts`, `deerflowParity.test.ts`, `toolSafety.test.ts`, `dataWorkflowOrchestration.test.ts`, `safetyFsAstTools.test.ts`, and Brain phase tests pass `100%`.
4. **Security, Privacy & Billing Suites:** `secretScrubber.test.ts`, `shellAstGuard.test.ts`, `securityPrivacyMcp.test.ts`, `privacyAndBilling.test.ts`, `billingPolicy.test.ts`, and `windowsSandbox.test.ts` pass `100%`.
5. **Production Build:** `pnpm.cmd run build` (`electron-vite build` + `build:renderer`) exits `0`.

---

## 18. Risks and Unresolved Questions

2. **Task & Memory Surface Convergence (B3+):** `TaskGraphStore`, `taskSet`, `taskNote`, `todoList`, and `kanbanManage` (and `WorkingMemoryManager` vs. `scopedMemory.ts` vs. `projectMemories.ts`) still need explicit B3+ consolidation.
3. **OpenCode Uninspected:** OpenCode is not present in `.dev/`; its architecture and license remain unverified (`NEEDS MORE RESEARCH`).
4. **Multi-Language AST/LSP Editing:** Current `symbolEdit.ts` relies on the TypeScript Compiler API; supporting Python/Rust/Go symbol editing safely requires wiring `electronMain/lsp/serverManager.ts`.

---

## 19. Source References and Inspected File Paths

- **NinIDE Documentation:** `AGENTS.md`, `.agents/AGENTS.md`, `.agents/memory/project-map.md`, `docs/architecture.md`, `docs/NINIDE.md`, `docs/README.md`.
- **NinIDE Brain & Agent Host:** `src/app/code/electronMain/host/agent/brain/index.ts`, `brain/controller/agentController.ts`, `brain/memory/contextPin.ts`, `brain/processors/processorTypes.ts`, `providers/failoverPolicy.ts`, `providers/modelPolicy.ts`, `deepseek/windowsSandbox.ts`.
- **NinIDE Tools & Tests:** `tools/toolSafety.ts`, `tools/router/catalog.ts`, `tools/workflow/index.ts`, `tools/workflow/checkpoints.ts`, `tools/workflow/flow.ts`, `tools/fs/index.ts`, `tools/ast/index.ts`, `brain/serenaHermesParity.test.ts`, `brain/deerflowParity.test.ts`, `tools/dataWorkflowOrchestration.test.ts`, `tools/safetyFsAstTools.test.ts`, `tools/toolSafety.test.ts`.
- **External Agents Inspected Locally (`.dev/`):**
  - `.dev/mastra-main/LICENSE.md`
  - `.dev/deer-flow-main/LICENSE`, `backend/packages/harness/deerflow/agents/lead_agent/agent.py`, `backend/packages/harness/deerflow/tools/builtins/*`, `backend/packages/harness/deerflow/agents/memory/backends/deermem/*`
  - `.dev/hermes-agent-main/LICENSE`, `agent/*`, `tools/*`
  - `.dev/serena-main/LICENSE`, `src/serena/agent.py`, `src/serena/tools/*`, `src/solidlsp/*`
  - `.dev/software-agent-sdk-main/LICENSE`, `openhands-sdk/openhands/sdk/agent/agent.py`, `openhands-sdk/openhands/sdk/conversation/*`, `openhands-sdk/openhands/sdk/security/*`, `openhands-tools/openhands/tools/*`

---

## 20. Brain Per-Step Hot-Path Performance (`IMPLEMENTED` / `TESTED`)

The canonical Brain pipeline is invoked on every model step (the Pi `context` and `turn_end` hooks). Its persistence path uses the **synchronous** `node:sqlite` `DatabaseSync` driver on the Electron Main process, so every `runExclusive(...)` (`BEGIN IMMEDIATE`) blocks the event loop and delays streaming/IPC. A provider-free, deterministic harness (`brain/test/brainHotPathPerf.test.ts`) counts exclusive write transactions as the perf signal. Optimizations below never remove reasoning, verification, safety, or memory behaviour:

| Hot-path work | Where | Optimization | Measured signal (200 steps) |
|---|---|---|---|
| Redundant per-step state-signal writes | `brain/signals/signalLane.ts` (`sendSignal` memo keyed by `threadId::cacheKey`, skipping `transient`) | Suppress identical non-transient state payloads before opening a transaction | state-signal send: **400 → 2** tx |
| Working-memory no-op sync | `brain/memory/workingMemory.ts` (`syncFromWorkspaceTracker` equality guard) | Skip the write when merged fields are unchanged | no-op sync: **200 → 0** tx |
| Per-step signal drain | `packages/runtime/storage/src/sqlite/signalQueueStore.ts` (`takePendingForRun`) | Transaction-free queue-serialized probe; open `BEGIN IMMEDIATE` only when rows are pending | drain/ack steady state: **398 → 0** tx (~55 ms → ~17 ms) |
| Per-step acknowledge | same file (`acknowledgeRun`) | Transaction-free probe; open a transaction only when a run has taken rows | (counted above) |

- **New driver primitive:** `SqliteDriver.runQueued(callback)` (`packages/runtime/storage/src/sqlite/driver.ts`) runs on the same in-process write queue (so it can never observe an open write transaction) without opening one and without being counted as a write. Correctness is preserved because the mutation re-reads and re-checks inside the subsequent exclusive transaction.
- **Correctness audit (`TESTED`):** `brain/test/brainSignalAudit.test.ts` verifies per-thread memo isolation, restart recovery against persisted history, real-change/oscillation non-suppression, concurrency (identical parallel sends persist once; concurrent drains take a set once; concurrent acknowledges never double-consume), transient handling, and the drain/ack fast-path (no lost signals, transient delete + non-transient consume on acknowledge).
- **Correctness fixes in this pass:** content-addressed state hints from `expectedReply.ts`, `semanticRecall.ts`, and `evals/strategyPlaybook.ts` previously passed `transient: true` with `category: "state"`, which `SignalLane` rejects — they now emit non-transient, dedupable state signals.
- **Remaining budget:** the driver already has `brain_signals_thread_status_idx` and `brain_signals_run_idx` for the drain/ack probes, so the fast path is index-backed. Further per-step constants (`taskState`/`goalState` store reads, prompt assembly, model TTFT) are measured by category in the Phase 2 profiling workstream.

---

## 21. End-to-End Correlation-ID Tracing (`IMPLEMENTED` / `TESTED`)

Phase 2 §3 adds **observability-only** tracing across the canonical Brain pipeline. It does **not** create a new tracing framework: it is a thin correlation layer (`brain/observability/trace.ts`) over the existing diagnostics sink (`diagnostics/flightRecorder.ts`), and it **reuses** the existing canonical `traceId` rather than minting a parallel id. It changes no reasoning, memory, signal, or tool behaviour.

### 21.1 Correlation-ID ownership

| Identifier | Owner | Meaning |
|---|---|---|
| `traceId` | **IPC boundary** (`@app/logging-shared` `generateTraceId`; already threaded through `agentHost.prompt/steer/followUp` and reused by billing as the idempotency key) | One id per originating user request. The Brain **adopts** it via `beginTrace(sessionId, traceId)`; it never mints a competing id. |
| `sessionId` | Brain session state (one active trace per session) | The thread the work runs on. |
| `runId` | `piHookBridge` session state (`randomUUID` at `agent_start`; sub-runs use `critic-*`, `pb-fail-*`, `pb-win-*`) | One agent run. |
| `stepRunId` | `piHookBridge` (`${runId}:${stepIndex}`) | One model step within a run. |
| `spanId` / `parentSpanId` | diagnostics span registry (`flightRecorder`) | Span tree within a trace. |

### 21.2 Trace lifecycle

1. **IPC entry** — `agentPrompt.prompt/steer/followUp` call `beginTrace(sessionId, traceId)` with the canonical `traceId`. `steer`/`followUp` only start a trace when none is live, so an in-flight run keeps its trace.
2. **`agent_start`** — reuses the registered trace (or begins one for a brain-only run); resets `runId`/`stepIndex`; opens the `brain.turn` span.
3. **Per stage** — `before_agent_start` → `brain.pipeline.input`; `context` → `brain.pipeline.inputStep`; `turn_end` → `brain.pipeline.outputStep`; `agent_end` → `brain.pipeline.outputResult`.
4. **Signals** — the built-in signal-drain processor opens `brain.signal.drain`; the `turn_end` hook opens `brain.signal.ack` (or `brain.signal.release` on a retry).
5. **Tools** — `tool_execution_start`/`_end` open/close `brain.tool.<name>` keyed by `toolCallId` (`handleSessionEvent.ts`).
6. **Subagents** — `emitSubagentLifecycle` opens `brain.subagent.<type>` keyed by `subagentId`, parented to the **parent session's** trace (`subagents/common/session.ts`).
7. **`agent_settled`** — ends the `brain.turn` span (turn duration = `agent_start` → `agent_settled`).
8. **`session_shutdown`** — ends the turn span, releases the run, resets trackers, and calls `endTrace(sessionId)`. This is the cancellation/cleanup path: it prevents any leaked trace or span.

### 21.3 Event schema

- **Span** — finished spans are kept in a bounded in-memory ring: `CompletedDiagnosticSpan { spanId, name, startedAt, endedAt, durationMs, sessionId?, traceId?, parentSpanId?, error? }` (`getRecentCompletedSpans(limit, traceId?)`). Active spans additionally carry a scrubbed `detail`.
- **Breadcrumb** — `DiagnosticRecord { ts, level, category, message, sessionId?, traceId?, activeTool?, durationMs?, stack?, meta? }` (bounded, `getRecentBreadcrumbs`).
- **Span names** are static labels only: `brain.turn`, `brain.pipeline.{input,inputStep,outputStep,outputResult}`, `brain.proc.<stage>.<processorId>` (verbose only), `brain.signal.{drain,ack,release}`, `brain.tool.<sanitizedName>`, `brain.subagent.<type>`.
- `end(extra?)` accepts only tiny identifier/counter objects; these are serialized and passed through redaction (never user data).

### 21.4 Timing definitions

| Measurement | Source span | Scope |
|---|---|---|
| Total turn duration | `brain.turn` | local |
| Brain pipeline duration (per stage) | `brain.pipeline.*` | local |
| Individual processor duration | `brain.proc.*` (verbose) | local |
| Signal drain / ack / release | `brain.signal.*` | local |
| Tool execution | `brain.tool.*` | local |
| Subagent lifecycle | `brain.subagent.*` | local |
| SQLite write-transaction latency (queue wait + execution) | pre-existing `StorageMetricsRegistry` (`storageMetricsRegistry()`, `healthSnapshot().metrics.totalLatencyMs / maxLatencyMs`) | storage |
| SQLite queue depth | `healthSnapshot().queueDepth` | storage |

All Brain spans measure **local processing** only. **Model request duration, TTFT, and IPC/streaming delivery latency are provider/transport concerns** and are not recorded by this layer — they are **omitted, never reported as zero**. SQLite write-transaction latency and queue depth are measured by the pre-existing storage metrics registry (reused, not duplicated) and surfaced by the provider-free harness; per-transaction **read** duration (`runQueued`) and a pure queue-wait/execution split are not individually attributed (see §21.7).

### 21.5 Privacy protections

- Only identifiers, static labels, and durations enter spans; **no prompt contents, user data, credentials, or secrets**.
- Every message/detail passes through `redactText` (key=value masking → `***`) and `scrubDiagnosticText` (labeled `[REDACTED:<LABEL>]` for OpenAI/Anthropic/GitHub/AWS/Google/JWT/PEM secrets).
- Tracing is **off by default**; when off the span helpers collapse to no-ops, so runtime behaviour is byte-for-byte unchanged.

### 21.6 Configuration

| Knob | Values | Default |
|---|---|---|
| `NINSOR_BRAIN_TRACE` (env) | `off` \| `basic` \| `verbose` | `off` |
| `NINSOR_BRAIN_TRACE_SAMPLE` (env) | `0..1` deterministic per-`traceId` sampling (FNV-1a) | `1` |
| `configureBrainTracing({ mode, sampleRate, maxActiveTraces, maxSpansPerTrace })` | programmatic | — |

Bounds and back-pressure: `maxActiveTraces = 128` (oldest evicted), `maxSpansPerTrace = 500` (further spans dropped), completed-span ring `MAX_COMPLETED_SPANS = 1000`, breadcrumbs `MAX_BREADCRUMBS = 150`. Logging is buffered (flush at 150 ms / on error / every 25 lines) so there is **no synchronous disk write per trace event**. Recommended: production `off` (or `basic` + low sample), development `basic`, profiling `verbose`. Measured local overhead (provider-free harness): disabled ≈ 0.1 µs/span (no-op), enabled ≈ 1.2–1.3 µs/span.

### 21.7 Known limitations

- Per-processor and point-event spans are emitted **only** in `verbose` mode, to bound event volume.
- Model request duration, TTFT, and IPC/streaming latency are **not measurable** inside the Brain pipeline from the provider-free harness; they are omitted rather than reported as zero.
- SQLite **write**-transaction latency is measured (queue-wait + execution combined) and queue depth is reported, but per-transaction **read** duration (`runQueued`) is not individually timed and the queue-wait/execution split is not separated.
- Spans are **in-memory only** (not persisted); only breadcrumbs reach the diagnostics log file.
- Sampling is deterministic per `traceId` (not random), so the same request id always samples the same way; each new IPC request receives a new `traceId`.
- A subagent that outlives its parent trace's window still records a span but may resolve without a parent (`parentSpanId` absent) instead of failing.

---

## 22. Full Brain Profiling Results — Phase 2 §4 (`IMPLEMENTED` / `TESTED`)

Phase 2 §4 profiles the **local** cost of every Brain subsystem. No model, no provider, no network: every measurement runs on the Electron main process against a throwaway SQLite database. The harness lives at `brain/test/brainPhaseFourProfiling.test.ts` and reports `median / p95 / min / max` in µs plus SQLite write-transaction counts.

### 22.1 Profiling categories covered (A–H, high-resolution timers)

The harness uses `process.hrtime.bigint()` (nanosecond resolution) — the previous `performance.now()` millisecond timer rounded sub-microsecond hot-path operations to `0.00 µs` and hid the real bottlenecks. All numbers below are post-warmup medians from the rewritten harness.

| Category | Subsystem | Operations profiled |
|---|---|---|
| A | Pipeline orchestration | `ProcessorRunner.runProcessInput / processInputStep / processOutputStep / processOutputResult` (17 processors), noop rate |
| B | State management | `DurableGoalStore.setObjective / updateObjectiveText / completeObjective / getObjective`, `TaskGraphStore.writeTasks / getTasks`, `TaskNotesStore.upsertNote / getNotes`, JSON serialize/deserialize, repeated state snapshot cycle |
| C | Memory system | `WorkingMemoryManager.sync / get / formatForPrompt`, `readCanonicalWorkspacePins`, `KnowledgeService.upsertKnowledge / recallHybrid`, `ObservationalMemoryStore.appendSyncObservation / listGenerations`, signal-lane dedup memo, compaction CAS retry |
| D | Prompt & context assembly | `formatSignalForContext`, system prompt assembly (observer/reflector), context assembly with 20 signals, `estimateTextTokens`, `estimateAgentMessageTokens`, `computeTextEmbedding` (small/large), repeated fragment concat |
| E | Tool discovery & scheduling | `createWorkspaceCodeModeTools`, `renderDeclarations`, parallel/sequential scheduling (5/20 items), contended write queue-wait |
| F | Subagents | lifecycle span, context construction, result aggregation (10 results), cleanup `endTrace` |
| G | SQLite & storage | read query (`listSignals` 50 rows), write transaction (`enqueue`), no-op drain/ack, `runQueued` queue-wait, `StorageMetricsRegistry` health snapshot, 1KB payload serialize/deserialize |
| H | Runtime & streaming | event-loop delay, hook execution (`processInputStep`/`processOutputStep`), full agent step, stream chunk accumulation, tracing span overhead, renderer delivery delay (not measurable — noted) |

### 22.2 Measurements by category (median µs / p95 µs; this host)

**Category A — Pipeline orchestration (17 processors, 35.3% noop rate):**

| Operation | median | p95 | max |
|---|---|---|---|
| `runProcessInput` | 23.65 | 39.80 | 211.90 |
| `runProcessInputStep` | 9.20 | 17.20 | 586.30 |
| `runProcessOutputStep` | 6.10 | 7.20 | 64.30 |
| `runProcessOutputResult` | 11.40 | 18.20 | 21.20 |
| **full pipeline (17 procs)** | **67.75** | 148.90 | 2253.70 |

> Orchestration overhead is small (~68 µs for 17 processors). 35.3% of processor invocations are no-ops (processors returning `undefined`/same state) — the dispatch loop pays the cost of iterating processors that do nothing.

**Category B — State management:**

| Operation | median | p95 | max |
|---|---|---|---|
| `goal.setObjective` (cold, first write) | 1530.60 | — | — |
| `goal.updateObjectiveText` (CAS + SQLite write) | 265.85 | 429.40 | 897.20 |
| `goal.completeObjective` (CAS + SQLite write) | 624.25 | 1598.20 | **29930.60** |
| `goal.getObjective` (repeated read) | 54.70 | 108.80 | 271.20 |
| `taskGraph.assignTaskIds` (10 tasks) | 20.30 | 41.60 | 179.70 |
| `taskGraph.assignTaskIds` (100 tasks) | 184.90 | 361.10 | 1619.20 |
| `taskGraphStore.writeTasks` (100 tasks, SQLite write) | 663.00 | 1320.00 | 2561.50 |
| `taskGraphStore.getTasks` (in-turn cache hit) | **0.40** | 0.40 | 9.90 |
| `taskNotes.upsertNote` (in-memory) | <1 | — | — |
| `taskNotes.getNotes` (in-memory) | <1 | — | — |
| JSON serialize (1 KB) | 5.40 | 8.20 | 17.20 |
| JSON deserialize (1 KB) | 1.70 | 2.00 | 5.50 |

> `TaskGraphStore.getTasks` is effectively free (in-turn cache). `writeTasks` and `goal.completeObjective` pay SQLite `BEGIN IMMEDIATE` and show multi-ms tail spikes (IO/GC stalls).

**Category C — Memory system:**

| Operation | median | p95 | max |
|---|---|---|---|
| `workingMemory.sync` (no-change) | 30.20 | 45.30 | 120.00 |
| `workingMemory.get` | 26.10 | 58.50 | 190.00 |
| `workingMemory.formatForPrompt` | 25.00 | 53.30 | 251.20 |
| `readCanonicalWorkspacePins` (empty) | **960.65** | 1925.00 | 3435.50 |
| `knowledge.upsert` (embedding + write) | 759.45 | 1340.70 | 11909.30 |
| **`knowledge.recallHybrid`** | **5328.50** | **8543.60** | **15225.90** |
| `observationalMemory.appendSyncObservation` | 500.65 | 1323.10 | 1970.50 |
| `observationalMemory.listGenerations` | 191.80 | 424.70 | 21601.10 |
| signal-lane dedup memo hit | 1.90 | 1.90 | 8.20 |
| compaction CAS retry (no-op) | 0.50 | 0.60 | 2.20 |

> **`knowledge.recallHybrid` is the dominant local bottleneck** (5.3 ms median). It scans all scopes and runs vector search. `readCanonicalWorkspacePins` is ~1 ms even when empty.

**Category D — Prompt & context assembly:**

| Operation | median | p95 | max |
|---|---|---|---|
| `formatSignalForContext` | 2.60 | 2.70 | 10.10 |
| system prompt: observer (842 chars) | 0.10 | 0.20 | 66.00 |
| system prompt: reflector (514 chars) | 0.10 | 0.20 | 38.90 |
| context assembly (20 signals) | 39.75 | 113.80 | 1064.70 |
| `estimateTextTokens` (small, 5 tokens) | 0.10 | 0.30 | 57.20 |
| `estimateTextTokens` (large, 1173 tokens) | 0.10 | 0.20 | 37.00 |
| `estimateAgentMessageTokens` | 0.20 | 0.30 | 458.30 |
| `computeTextEmbedding` (small text) | 153.10 | 295.90 | 937.40 |
| `computeTextEmbedding` (large text) | 586.30 | 1186.70 | 2293.80 |
| repeated fragment concat (100) | 0.60 | 4.70 | 130.60 |

> Token estimation is negligible. `computeTextEmbedding` (local hash embedding) is the notable cost at 0.15–0.6 ms, called on every knowledge upsert and recall query.

**Category E — Tool discovery & scheduling:**

| Operation | median | p95 | max |
|---|---|---|---|
| `createWorkspaceCodeModeTools` (discovery) | 3.30 | 3.70 | 16.60 |
| `renderDeclarations` | 78.25 | 163.00 | 1134.30 |
| parallel scheduling (5) | 1.50 | 2.00 | 5.20 |
| parallel scheduling (20) | 6.05 | 15.60 | 79.50 |
| sequential scheduling (5) | 1.20 | 2.00 | 45.00 |
| sequential scheduling (20) | 3.40 | 5.40 | 20.20 |
| contended write queue-wait | 1.60 | 1.60 | 11.30 |

> Tool discovery and scheduling are cheap. `renderDeclarations` at ~78 µs is the largest tool-path cost but still sub-millisecond.

**Category F — Subagents:**

| Operation | median | p95 | max |
|---|---|---|---|
| subagent lifecycle span | 3.20 | 4.50 | 26.40 |
| subagent context construction | 1.20 | 1.30 | 3.40 |
| result aggregation (10 results) | 3.50 | 5.10 | 133.40 |
| cleanup `endTrace` | 0.30 | 0.40 | 66.50 |

> Subagent bookkeeping is negligible. The real subagent cost is the delegated model call (not measured here).

**Category G — SQLite & storage:**

| Operation | median | p95 | max |
|---|---|---|---|
| read: `listSignals` (50 rows) | 396.70 | 856.50 | 4834.40 |
| write: `enqueue` (BEGIN IMMEDIATE) | 449.55 | 934.90 | **31716.40** |
| no-op drain/ack (empty queue) | 65.20 | 137.40 | 452.20 |
| `runQueued` queue-wait | 15.80 | 34.90 | 185.40 |
| `StorageMetricsRegistry`: writes=271, avg=0.73 ms, max=35 ms | — | — | — |
| serialize 1 KB payload | 5.40 | 8.20 | 17.20 |
| deserialize 1 KB payload | 1.70 | 2.00 | 5.50 |

> Write transactions show extreme tail latency (31.7 ms max). The empty drain/ack fast-path correctly opens **0 write transactions**. `runQueued` reads are not metered by `StorageMetricsRegistry`.

**Category H — Runtime & streaming:**

| Operation | median | p95 | max |
|---|---|---|---|
| event-loop delay | 8.50 | 40.30 | 171.90 |
| hook: `processInputStep` | 2.30 | 2.40 | 8.50 |
| hook: `processOutputStep` | 2.30 | 2.40 | 3.90 |
| full agent step | 4.30 | 5.20 | 13.40 |
| stream accumulate (50 chunks) | 1.40 | 2.30 | 13.60 |
| tracing span overhead | 0.30 | 0.30 | 96.30 |
| renderer delivery delay | **NOT MEASURABLE** | — | — |

> Tracing overhead is ~0.3 µs per span. Renderer delivery delay requires an Electron IPC round-trip and is intentionally not fabricated.

### 22.3 Ten benchmark scenarios (end-to-end micro-simulations)

| Scenario | median µs | p95 µs | max µs |
|---|---|---|---|
| S1: empty turn (pipeline + drain/ack) | 62.75 | 107.10 | 337.10 |
| S2: single tool call lifecycle | 0.40 | 2.60 | 12.70 |
| S3: 10 sequential tool calls | 1.90 | 24.10 | 64.00 |
| S4: 5 parallel tool calls (Promise.all) | 2.20 | 14.80 | 24.40 |
| S5: subagent spawn + finish | 2.60 | 4.10 | 10.70 |
| S6: goal update cycle (update→complete) | 904.15 | 1654.60 | 2356.30 |
| S7: memory recall — small corpus (10 nodes) | 1303.00 | 3381.10 | 12079.80 |
| **S7: memory recall — large corpus (200 nodes)** | **23540.20** | **46732.40** | **76353.30** |
| S8: drain + ack under load (50 pending) | 51.15 | 76.30 | 100.70 |
| S9: prompt assembly (20 signals → string) | 27.90 | 34.60 | 1111.40 |
| S10: concurrent 3-turn interleaved | 148.40 | 198.20 | 286.00 |

### 22.4 Top 10 measured bottlenecks (prioritized)

| # | Bottleneck | Category | Median | p95 | Confidence |
|---|---|---|---|---|---|
| 1 | `KnowledgeService.recallHybrid` — full `listNodes` scan per scope + vector search | C | 5328 µs | 8544 µs | **Measured** |
| 2 | Large-context memory recall (200 nodes) — scales linearly with corpus | C (S7) | 23540 µs | 46732 µs | **Measured** |
| 3 | SQLite write transaction tail latency (`enqueue`, `completeObjective`) | G/B | 450–624 µs | 935–1598 µs, **max 31.7 ms** | **Measured** |
| 4 | `readCanonicalWorkspacePins` — ~1 ms even on empty workspace | C | 961 µs | 1925 µs | **Measured** |
| 5 | `TaskGraphStore.writeTasks` (100 tasks, SQLite write) | B | 663 µs | 1320 µs | **Measured** |
| 6 | `goal.completeObjective` (CAS retry + write) | B | 624 µs | 1598 µs | **Measured** |
| 7 | `KnowledgeService.upsertKnowledge` (embedding + write) | C | 759 µs | 1341 µs | **Measured** |
| 8 | `ObservationalMemoryStore.appendSyncObservation` (write) | C | 501 µs | 1323 µs | **Measured** |
| 9 | `computeTextEmbedding` (local hash, large text) | D | 586 µs | 1187 µs | **Measured** |
| 10 | 35.3% processor noop rate — dispatch loop iterates processors that do nothing | A | 68 µs (full) | 149 µs | **Measured** |

**Confirmed NOT bottlenecks:** pipeline dispatch (68 µs for 17 procs), signal drain/ack on empty queue (65 µs, 0 txns), working-memory no-change sync (30 µs), tool discovery (3 µs), subagent lifecycle (3 µs), tracing span overhead (0.3 µs), `TaskGraphStore.getTasks` cache hit (0.4 µs), token estimation (0.1–0.2 µs).

### 22.5 Missing instrumentation (NOT measured — requires provider/Electron)

- **Model request duration / TTFT / inter-token latency** — no provider instrumentation; not fabricated.
- **Renderer IPC delivery delay** — requires Electron round-trip; marked `NOT MEASURABLE`.
- **`runQueued` read latency metering** — `StorageMetricsRegistry` only records writes; reads via `runQueued` are invisible to metrics.
- **Per-processor breakdown when processors do real work** — the 35.3% noop rate is measured, but per-processor work cost under load is not.
- **Compaction under real memory pressure** — only the no-op CAS retry path is measured.
- **Subagent delegated model-call cost** — only the bookkeeping is measured.

### 22.6 Prioritized optimization roadmap (diagnosis only — no changes applied)

| Priority | Proposed change | Expected benefit | Risk |
|---|---|---|---|
| **P0** | Index/scope-filter `recallHybrid`'s `listNodes` scan; cache embeddings; avoid re-scanning all scopes | Cut 5.3 ms → sub-ms on small corpus; linear scaling capped | Cache invalidation correctness |
| **P0** | Batch SQLite writes; use `runQueued` read-probe before `BEGIN IMMEDIATE`; reduce write-txn count per turn | Eliminate 31.7 ms tail spikes; reduce p95 | Transaction atomicity, ordering |
| **P1** | `readCanonicalWorkspacePins`: memoize empty-result; defer pin scan until first signal | Cut ~1 ms per turn from memory path | Stale pin detection |
| **P1** | Skip no-op processors early (return `skip` flag) instead of full dispatch | Cut pipeline overhead by ~35% | Processor contract change |
| **P2** | Add `runQueued` read metering to `StorageMetricsRegistry` | Visibility into read-path cost | Low |
| **P2** | Add per-processor work-cost breakdown to verbose tracing | Diagnose per-processor hot spots | Low (observability only) |

### 22.7 Constraints & non-goals

- This phase is **diagnosis only**. No optimization was applied to the Brain, SQLite driver, or memory services.
- All numbers are **local** (no provider, no network). Model request duration, TTFT, and IPC/streaming latency are out of scope and **not reported as zero**.
- Absolute µs values vary by host; the **deterministic signals** are: transaction counts (memo hit = 0, miss = 1), the 35.3% noop rate, and the linear scaling of `recallHybrid` (10 → 200 nodes = ~18x).
- The harness is a Vitest test file; it does not modify production code, credentials, provider config, or runtime data.
- Tracing span overhead is confirmed at ~0.3 µs — the §21 tracing layer adds negligible cost.

## 23. Phase 2 §5.1 — Knowledge Retrieval Optimization (recallHybrid)

### 23.1 Root cause

Phase 2 §4 identified `knowledge.recallHybrid` as the dominant local bottleneck
(`5.263 ms` small median, `23.540 ms` median / `46.732 ms` p95 at 200 nodes).
Source-level investigation of `KnowledgeService.recallHybrid` →
`KnowledgeGraphStore.searchSemanticVectors` / `listNodesContainingAny` /
`listEdgesFromNodes` found five compounding costs scaling with corpus size:

1. **Repeated `JSON.parse` & full-column vector scans.**
   `searchSemanticVectors` loaded full vector rows (including `vector_json`,
   `text_preview`, and `metadata_json`) across up to 1,000 rows per scope, calling
   `JSON.parse(vector_json)` and `JSON.parse(metadata_json)` on every candidate
   on every recall.
2. **Dense cosine-similarity norms over sparse L2-normalized vectors.**
   Every vector written by `computeTextEmbedding` is L2-normalized with ~90%
   sparse zero dimensions, yet `cosineSimilarity` computed two full 384-dim
   norm reductions per candidate.
3. **Full-scope `LIKE` scans without full-text indexing.**
   Even after removing `lower()`, `listNodesContainingAny` executed up to 24
   `title/body/tags_json LIKE '%token%'` scans across all rows in scope, loading
   up to 1,000 candidate nodes before lexical ranking.
4. **Over-eager graph edge queries.**
   `recallHybrid` called `listEdgesFromNodes` across every merged candidate node
   ID before deduplication and `.slice(0, limit)` instead of loading edges only
   for the final winning hits (`<= limit`).
5. **Embedding cache missing model/dims identity & hit/miss telemetry.**
   `codebaseIndexer.ts`'s `embeddingCache` did not encode `model`, `dims`, or
   cache version into its SHA-256 key and did not track hit/miss/call rates.

Scope isolation was verified correct across `user`, `workspace:*`, `project:*`,
and `thread:*` (`scope_key IN (...)` on all SQL vector, FTS5, and node queries).

### 23.2 Changes applied (scope: retrieval path only)

| File | Change |
|---|---|
| `packages/runtime/storage/src/sqlite/brainMigrations.ts` | Added Migration `v17`: covering index `memory_vectors_cover_idx(scope_key, source_kind, updated_at DESC, vector_id)` plus `knowledge_nodes_fts` FTS5 virtual table (`node_id UNINDEXED, scope_key UNINDEXED, title, body, tags_text, tokens`) backfilled from `knowledge_nodes` and maintained on delete via trigger `knowledge_nodes_fts_ad`. |
| `packages/runtime/storage/src/sqlite/knowledgeGraphStore.ts` | Upgraded `searchSemanticVectors` to scan `vector_id` via the covering index, batch-fetch `vector_json` only on cache misses, score using `sparseDotProduct()` (non-zero query dimensions only) without allocating/parsing `metadata_json` on non-winners, and hydrate `text_preview`/`metadata_json` only for top `<= limit` winners. Preserved `LIMIT 1000` parity, bounded LRU `parsedVectorCache` (8192 entries), and `runExclusive` invalidation on write/update/delete. Added `getLastRecallStats()`. |
| `packages/runtime/storage/src/sqlite/knowledgeGraphStore.ts` | Upgraded `upsertNode` to maintain `knowledge_nodes_fts` atomically inside `runExclusive`, and upgraded `listNodesContainingAny(scopeKeys, tokens, maxCandidates)` to query `knowledge_nodes_fts` with `ORDER BY bm25(...) LIMIT ?` (preserving automatic SQL `LIKE` fallback if `knowledge_nodes_fts` is absent). Chunked `getNodesByIds` at 500 IDs. |
| `src/app/code/electronMain/host/agent/brain/memory/knowledgeService.ts` | Bounded lexical candidate cap (`Math.max(48, limit * 8)`), kept LRU `tokenizedTextCache` (`nodeId:updatedAt`, max 4096), deferred `listEdgesFromNodes` so edges are fetched only for final `deduped` winners (`<= limit`), and added `__clearTokenizedTextCacheForTest()`. |
| `src/app/code/electronMain/host/agent/context/codebaseIndexer.ts` | Extended canonical `embeddingCache` key to `sha256("${modelId}\|${dims}\|v${version}\|${normalizedText}")`, keeping bounded 2000-entry LRU, `NINSOR_EMBEDDING_CACHE_DISABLED=1` fallback, and added `hits`, `misses`, `calls`, `hitRate`, `model`, `dims` telemetry to `getEmbeddingCacheStats()`. |
| `src/app/code/electronMain/host/agent/brain/memory/test/knowledgeRecall.test.ts` | Expanded from 7 to 13 tests covering `project`/`thread` + shared `user` scopes, empty & 1,250-node corpora, stale vector/token/FTS5 invalidation on `upsertNode`, concurrent reads/writes, embedding cache invalidation/fallback, and FTS5-vs-`LIKE` recall equivalence. |
| `src/app/code/electronMain/host/agent/brain/test/knowledgeRecallBenchmark.test.ts` | Expanded diagnostic benchmark across `10`, `100`, `200`, `1,000`, and `2,500` nodes (cold & warm) reporting latency (median/p95), scanned/ranked counts, SQL queries, cache hit rates, embedding calls, and heap delta. |

**Not changed:** Brain processor ordering, goal/task state, signal queue, tool
scheduling, subagent architecture, memory ownership boundaries, provider
configuration, billing/security policies, SQLite batching, no-op processor
skipping. No production runtime data was touched.

### 23.3 Cache design

- **Parsed-vector cache** (`KnowledgeGraphStore.parsedVectorCache`): keyed by
  `vector_id`, value = `number[]`. Bounded LRU (8192 entries ≈ 24 MB).
  Invalidated atomically inside `upsertNode` (`kv:${nodeId}`),
  `upsertMemoryVector` (`vectorId`), and delete paths within `runExclusive`.
- **Tokenized-text cache** (`KnowledgeService.tokenizedTextCache`): keyed by
  `nodeId:updatedAt`, value = `Set<string>`. Bounded LRU (4096 entries). Auto-rotates
  when `upsertNode` bumps `updatedAt`.
- **Canonical embedding cache** (`codebaseIndexer.ts:embeddingCache`): single
  process-wide 2000-entry LRU keyed by SHA-256 of `modelId | 384 | v1 | normalizedText`.
  Tracks `hits`, `misses`, `calls`, `hitRate`; supports opt-out via
  `NINSOR_EMBEDDING_CACHE_DISABLED=1`. No secrets persisted; no duplicate DB or cache.

### 23.4 Correctness verification

- `src/app/code/electronMain/host/agent/brain/memory/test/knowledgeRecall.test.ts` —
  13/13 passed (equivalence across FTS5 vs `LIKE` fallback, workspace isolation,
  `project:*`/`thread:*` + shared `user` scope, wikilink traversal, verified-provenance
  threshold, rare-identifier rescue, dedup, contradictory outdated filtering, precision/recall,
  empty/1,250-node scale, update invalidation across vectors/tokens/FTS5, 20-way concurrency,
  and embedding cache invalidation/fallback).
- `packages/runtime/storage/src/sqlite/test/brainStore.test.ts` — 5/5 passed (migration `v17`).

### 23.5 Before / after benchmarks

Measured on the same Windows host with the existing Phase 4 harness (`S7`,
unwrapped SQLite) and the dedicated `knowledgeRecallBenchmark.test.ts` (note:
the dedicated benchmark attaches a `prepare()` statement counter wrapper to
measure `dbQ`/`vecQ`, adding ~1–2 ms constant overhead on tiny corpora).

**Phase 4 `S7` harness (`brainPhaseFourProfiling.test.ts`, 3-token query "authentication login token"):**

| Corpus | Phase 2 §4 baseline | Pre-v17 pass | Final (v17 FTS5 + sparse + covering) | Total Δ vs §4 baseline |
|---|---|---|---|---|
| `smallContext` (10 nodes) | `5263.0 µs` | ~700–990 µs | **`1998.7 µs` med / `3114.9 µs` p95** | **−62.0%** |
| `largeContext` (210 nodes) | `23540.0 µs` (`46732 µs` p95) | `7297.1 µs` | **`4060.0 µs` med / `6472.6 µs` p95** | **−82.8% med / −86.1% p95** |

**Dedicated multi-scale benchmark (`knowledgeRecallBenchmark.test.ts`, 8-token query, cold clears `parsedVectorCache` + `tokenizedTextCache` + `embeddingCache`; warm runs 150 queries with primed caches):**

| Nodes | Pre-v17 cold med / p95 | Pre-v17 warm med / p95 | Final cold med / p95 | Final warm med / p95 | Scanned (vec / lex) | `dbQ` (warm) | Cache hits (vec / embed) |
|---|---|---|---|---|---|---|---|
| 10 | 1.20 ms / 3.72 ms | 0.78 ms / 1.24 ms | 5.13 ms* / 7.74 ms* | 2.03 ms* / 3.98 ms* | 10 / 10 | 5 | 100.0% / 99.3% |
| 100 | 5.25 ms / 8.74 ms | 2.80 ms / 5.72 ms | 6.80 ms* / 9.99 ms* | 4.43 ms* / 7.34 ms* | 100 / 48 | 5 | 100.0% / 99.3% |
| 200 | 8.79 ms / 16.11 ms | 4.80 ms / 7.62 ms | 10.32 ms / 16.32 ms | 5.34 ms / 7.71 ms | 200 / 48 | 5 | 100.0% / 99.3% |
| 1000 | 60.47 ms / 98.31 ms | 27.79 ms / 41.82 ms | **44.44 ms / 54.54 ms** (−26.5% / −44.5%) | **23.48 ms / 32.68 ms** (−15.5% standalone; 10.86–15.72 ms in warm suite runs) | 1000 / **48** (down from 1000) | 5 | 100.0% / 99.3% |
| 2500 | — | — | **62.20 ms / 77.78 ms** | **30.98 ms / 38.08 ms** | 1000 / **48** | 5 | 100.0% / 99.3% |

*\*Includes diagnostic SQLite `prepare()` proxy instrumentation + clearing `embeddingCache` on every cold sample.*

**Telemetry highlights (per warm recall at 1,000 & 2,500 nodes):**
- `embedCalls = 1` across 150 warm queries (`embedHit = 99.3%`).
- `vecParsed = 0` on warm cache (`vecHit = 100.0%`).
- `lexScanned = 48` via `knowledge_nodes_fts` BM25 cap (down from 1,000 rows in `LIKE` scan).
- `listEdgesFromNodes` reduced to final `deduped` winners (`<= limit`) instead of all merged candidates.

### 23.6 Git documentation status

`git check-ignore -v docs/UNIFIED_BRAIN_A_TO_Z.md` reports `.gitignore:36:!docs/UNIFIED_BRAIN_A_TO_Z.md`.
`.gitignore:31` ignores `docs/*` by default via an allowlist model, while lines 35–36
(`!docs/README.md`, `!docs/UNIFIED_BRAIN_A_TO_Z.md`) explicitly permit both canonical
documentation files so they can be tracked and committed without `--force` or
disabling the repo ignore pattern. Both files remain untracked (`??`) in git until
Master dj commits them.

### 23.7 Remaining limitations

- `searchSemanticVectors` scans up to `1,000` `vector_id`s per scope in JS. For
  corpora > 1,000 nodes per scope, semantic ranking caps at the 1,000 most
  recently updated vectors; FTS5 `knowledge_nodes_fts` rescues lexical matches across
  older nodes within its top `max(48, limit * 8)` BM25 candidates. Sub-linear
  vector ANN scaling across > 1,000 vectors would require an ANN extension (e.g.,
  SQLite `vec0` or HNSW) — deferred beyond Phase 2 §5.1.
- Caches (`parsedVectorCache`, `tokenizedTextCache`, `embeddingCache`) are
  in-process LRU Maps and warm lazily after restart (no extra persistence).
- Re-runs should call `clearEmbeddingCache()`, `__clearParsedVectorCacheForTest()`,
  and `__clearTokenizedTextCacheForTest()` when measuring cold behavior.

---

## 24. Advanced Multi-Index Search Brain (10K–100K+ Codebase Scale)

### 24.1 Phase 1 Audit — Previous Bottlenecks

Inspection and baseline profiling (`searchBenchmark.test.ts`) identified six critical bottlenecks in Ninsor's prior search path:

1. **Silent 1,200-file truncation:** `CodebaseIndexer.indexWorkspaceRoot` (`maxFiles ?? 1200`) and `runSearchSubagentQuery` (`perRootLimit = 1200`) stopped at 1,200 files, producing `0%` recall (`hybridFound=false`, `subagentFound=false`) when targets lay deeper in 10K+ file repositories.
2. **Synchronous cold AST blocking:** `querySemanticCodeChunks` synchronously indexed up to 1,200 files via `web-tree-sitter` + per-file SQLite transactions (`7,043 ms` for 1,200 files) inside the first search tool call.
3. **Runtime external binary gap in `grep`/`find`:** Built-in `@earendil-works/pi-coding-agent` `grep` and `find` bypassed `@vscode/ripgrep` (`rg.exe` v15.0.0) and attempted HTTP downloads of `fd`/`rg` on Windows hosts without system `PATH` binaries.
4. **No persistent trigram or multi-language symbol index:** Exact/regex searches (`searchSubagent`, `codeRank`) repeatedly re-walked directories and read files in JS, while `searchWorkspaceTsSymbols` took **`29,647.4 ms`** cold on NinIDE (`1,500`-file cap in `ast/program.ts`).
5. **`codebaseStore.searchHybrid` full-scan vector parsing:** Same `JSON.parse(vector_json)` × 1,500 rows + dense `cosineSimilarity()` issue resolved in §23 for Knowledge nodes remained unoptimized in `codebase_chunks`.
6. **No adaptive intent planner or disk freshness verifier:** Each search tool operated independently without intent classification, reciprocal rank fusion, comment/test demotion, or live disk snippet verification.

### 24.2 External Technologies Evaluated & Adopted

- **Microsoft `tgrep` (MIT) & Sourcegraph `Zoekt` (Apache-2.0):** Evaluated trigram inverted indexing, sorted varint delta postings, rarest-first intersection, conservative regex-to-trigram literal extraction, and live unindexed/dirty overlay search. Because neither `tgrep` nor `zoekt` binaries are bundled and managed Windows daemon packaging introduces orphan process risks, we implemented a native TypeScript + binary-sharded `TRGM` v1 trigram engine directly inside `host/agent/search/` paired with bundled `@vscode/ripgrep` (`15.0.0`, MIT) for live scans and unsafe-regex fallback.
- **Cursor Merkle/syntactic chunking model:** Reused Ninsor's existing SHA-256 content-hash skip checks, expanded Tree-sitter WASM grammars (`web-tree-sitter` 0.20.8 + `tree-sitter-wasms` 0.1.13) from 6 to 16 languages, and reused canonical `KnowledgeService` / `computeTextEmbedding` without adding a second embedding pipeline.
- **TS Compiler Service + `LspServerRegistry`:** Preserved `astDef`/`astRefs`/`astCalls`, raised `program.ts` cap from `1,500` to `6,000` files, and added persistent SQLite FTS5 `codebase_symbols` (`v18`) so `workspaceSymbols` answers in `< 10 ms` when indexed.

### 24.3 Modules & Schema Added / Upgraded

| Layer / File | Role |
|---|---|
| `packages/runtime/storage/src/sqlite/brainMigrations.ts` | Migration `v18`: `codebase_symbols`, `codebase_symbols_fts` (`fts5`), and `codebase_chunks_vec_idx` covering index. |
| `packages/runtime/storage/src/sqlite/codebaseStore.ts` | Batched `replaceFileIndexBatch` / `deleteFilesBatch`, `getFileRecord`, `listFileStats`, `searchSymbols`, and §23-parity sparse-dot + LRU `parsedVectorCache` in `searchHybrid`. |
| `src/app/code/electronMain/host/agent/search/types.ts` | Shared intent, strategy, coverage, path entry, and verified hit contracts. |
| `src/app/code/electronMain/host/agent/search/ripgrepAdapter.ts` | Bundled `@vscode/ripgrep` (`app.asar.unpacked`-safe) file listing & PCRE2 live fallback. |
| `src/app/code/electronMain/host/agent/search/pathIndex.ts` | **Index A (`RepositoryPathIndex`):** snapshot-persisted inventory, O(1) basename buckets, glob/ext/prefix lookup, dirty overlay. |
| `src/app/code/electronMain/host/agent/search/trigramCodec.ts` & `trigramIndex.ts` | **Index B (`ShardedTrigramIndex`):** binary `TRGM` v1 shards (16K–60K docs/shard, bounded 16-shard directory cache), delta-varint postings, tombstone bitmaps, git reconciliation, corrupt shard recovery. |
| `src/app/code/electronMain/host/agent/search/intentClassifier.ts` & `searchPlanner.ts` | 13-intent classifier, deterministic vocabulary expansion, weighted RRF fusion (`definition > implementation > reference > file > semantic > comment_or_test`). |
| `src/app/code/electronMain/host/agent/search/resultVerifier.ts` & `searchEngine.ts` | Live filesystem existence + line-drift verification, adaptive round-2 expansion & early stopping, watcher & tool mutation overlay. |
| `src/app/code/electronMain/host/agent/search/searchTools.ts` | Overrides `grep` & `find` via `registerGuardedTool` using `SearchEngine` + mutation hook. |
| `codebaseIndexer.ts`, `chunkIndex.ts`, `subagents/search/query.ts`, `knowledge.ts`, `workspaceSearch.ts`, `ast/symbols.ts`, `ast/program.ts`, `brain/index.ts` | Wired into unified `SearchEngine` & batched v18 storage without breaking workspace confinement or shutdown cleanup. |

### 24.4 Measured Before / After Benchmarks (Windows NTFS SSD)

Measured via `searchBenchmark.test.ts` on this host:

| Corpus & Workload | Before (Old Ninsor) | Bundled `rg` Live Scan | After (Search Brain) | Notes |
|---|---|---|---|---|
| **NinIDE (`2,078` files)** `workspaceSearch` | `2,137.6 ms` | — | **`3.7 ms`** (**577x faster**) | Warm `PathIndex` |
| **NinIDE (`2,078` files)** exact `grep` (`32` hits) | `1,906.3 ms` (`searchSubagent`) | `214.5–227.2 ms` | **`12.7 ms` p50 / `20.8 ms` p95** | Index build `1.48 s` (`3.5 MB` disk) |
| **NinIDE (`2,078` files)** `searchSubagent` | `1,906.3 ms` | — | **`18.1 ms`** (**105x faster**) | Full multi-index + verified snippets |
| **10,000 files** rare exact beyond 1,200 cutoff | **`0%` found (`hybridFound=false, subagentFound=false`)** | `1,333.9–3,129.4 ms` | **`2.85 ms` p50 / `4.12 ms` p95 (`found=true`)** | `1` candidate scanned; build `5.32 s`, `2.19 MB` disk; incr edit `3.53 ms` |
| **100,000 files** rare exact (`target = 85,000`) | **Missed** (`1,200`-file cap) | `21,020.7 ms` (`21.0 s`) | **`4.7 ms` p50 / `5.9 ms` p95 (`found=true`)** | `7` shards (`22.27 MB` disk); build `45.5 s`; RSS `303 -> 433 MB`; cold load+search `911.6 ms`; 4-way conc `47.1 ms` |

*Honesty note:* Corpora of **10K** and **100K** files were physically generated and measured end-to-end on disk. **200K–2M file corpora** were not benchmarked on disk in this session due to NTFS creation/cleanup overhead in Windows `%TEMP%`.

### 24.5 Test & Verification Status (`IMPLEMENTED`, `TESTED`, `NOT RUNTIME VERIFIED` in packaged Electron GUI)

- `trigramIndex.test.ts` — 3/3 passed (multi-shard binary search, Unicode/long-path handling, live mutation/delete overlay, `.env` secret shield, short-regex live fallback, corrupt shard recovery, `AbortSignal`).
- `searchBrain.test.ts` — 2/2 passed (all 12 Section 12 behavioral scenarios + confinement).
- `searchBenchmark.test.ts` — 2/2 passed across `NinIDE (2,078)`, `10K`, and `100K` (`NINSOR_SEARCH_BENCH_LARGE=100000`).
- `agentBrain.test.ts`, `agentFixes.test.ts`, `workspaceSearch.test.ts`, `codebaseIndexer.test.ts`, `brainStore.test.ts` — all passed.
- Remaining limitations: (1) External LSP servers (`gopls`, `pyright`, `rust-analyzer`) require user host installation; (2) Files > `512 KB` skip trigram shard indexing and are checked via `@vscode/ripgrep` live scan when unindexed; (3) Packaged `.exe` NSIS installer launch not run manually in GUI after final Search Brain edits.

---

## 25. Zero-Waste Brain Governance & Two-Layer Portable Extraction (`IMPLEMENTED` — Static, TypeScript & Unit Suites Verified; GUI Manual Launch Pending)

1. **Zero-Waste Telemetry & Hook Unification (`BrainAgentController`, `piHookBridge.ts`, `turnTelemetry.ts`, `memoryProcessor.ts`, `intent.ts`):**
   - Deduplicated duplicate `before_agent_start`, `context`, and `tool_execution_end` hook listeners into one canonical path (`1 / 1 / 1`).
   - Removed automatic per-step synthetic `{ role: "user" }` memory/signal injections and misleading `"avoid re-reading unchanged files"` contradictions so KV-cache prefixes stay stable across turns.
   - Added deterministic `0ms` turn-intent pruning (`classifyTurnIntent` + `pruneToolsForTurnIntent`) to drop unused mutating schemas on casual/readonly turns while **keeping user `thinkingLevel` strictly untouched (`preserveFullThinkingLevel`)**.
   - Consolidated overlapping `todoList` / `taskSet` / `dshCore` task plumbing onto `taskManage` (`taskGraph.ts` + `@app/agent` `TaskLedger`) with isolated non-workspace temp/StoragePort state instead of forced `.app/` workspace directories.
   - Decoupled inverted workbench config dependency (`mainAgent/core/agentRuntimeConfig.ts` -> `@app/platform-agent/common/runtimeConfig`).
2. **Portable `@app/agent` Engine (`packages/agent/`) & Swappable Main Software Slot (`AgentSlotRegistry` / `slotManager.ts`):**
   - Extracted portable runtime primitives (`ports.ts`, `protocol.ts`, `intent.ts`, `telemetry.ts`, `taskLedger.ts`, `promptComposer.ts`, `engine.ts`, `index.ts`) into `@app/agent` with zero `electron`, `react`, `@app/product`, `docs/uiRules.md`, or `browserAgent` coupling, bridged via `@app/sdk` (`mapNormalizedAgentEventToSdkEvent`).
   - Separated Electron Main boot/lifecycle (`bootstrap/appLifecycle.ts`, `bootstrap/recoverableError.ts`, `agentSlot/slotManager.ts`, `ipc/agentSlot.ts`, `electronMain/index.ts`, `electronMain/ipc/index.ts`) and Workbench shell/settings (`IDELayoutContent.tsx`, `useAppShellRuntime.ts`, `AgentsSettingsPage.tsx`) through `IAgentRuntimeProvider` + `AgentSlotRegistry` so standalone Zero-Agent mode (`APP_AGENT_DISABLED=1` or detached slot) and provider swapping work cleanly without modifying UI code.
   - Enforced boundary isolation and plain naming invariants (`scripts/checkAgentBoundary.ts`).
   - **Status Distinction:** Static boundary/architecture/IPC checks, TypeScript checks, portable/slot/brain Vitest proofs (`portableAgent.test.ts`, `agentSlot.test.ts`, `turnEfficiencyBenchmark.test.ts`), and `pnpm build` verify build and unit integration; live Electron GUI launch, multi-turn streaming against external LLM providers, and interactive provider toggle in the packaged desktop window remain `NOT RUNTIME VERIFIED` pending Master dj verification.

---

## 26. Harness Optimization & Universal Computer Use Subagent (`IMPLEMENTED` & `TESTED` Core + `RUNTIME VERIFIED` Read-Only Windows UIA STA Helper; Full Live Multi-Step GUI Scenarios Pending User Verification)

1. **Harness Boundary Separation (`Agent Harness != LLM Model` — `IMPLEMENTED` & `TESTED`):**
   - Removed all hardcoded Bangla/Banglish wordlists and fake human-language heuristics from `src/app/platform/agent/common/agent/intent.ts`, `src/app/platform/agent/node/brain/processors/clarifierGate.ts`, `src/app/platform/agent/node/brain/routing/complexityRouter.ts`, and `src/app/platform/agent/node/brain/controller/sessionTitler.ts`.
   - `classifyTurnIntent` and `assessPromptClarityAndImpact` now operate strictly on execution modes (`agent`, `plan`, `debug`, `ask`), slash commands (`/review`, `/explain`, `/debug`), and structural file/contract indicators (`IPC`, `SQLite`, `schema`, file-path counts).
2. **Priority Prompt Budgeting, Cross-Provider Thinking Sanitization & Wildcard Permissions (`IMPLEMENTED` & `TESTED`):**
   - Added Copilot Chat–inspired priority prompt budgeting (`src/app/platform/agent/node/context/promptBudget.ts`) integrated into `promptBuilder.ts`, `buildScaledCompactionFragments` in `compaction.ts`, cross-provider signed thinking replay stripping (`sanitizeCrossProviderThinking` in `thinkingState.ts` + `danglingToolRepair.ts`), specificity-first wildcard permissions & subagent non-escalation (`src/app/platform/agent/node/permissions/permissionRules.ts` + `hookPermission.ts`), and `computeSessionDiagnosticDelta` in `postEditVerify.ts`.
   - Unified `DelegationLedger` tracking across `searchSubagent`, `executionSubagent`, `batchTask`, and `computerUse`, plus `buildSubagentFirewallDigest` (`subagents/common/contextFirewall.ts`), `canDelegateAtDepth` (`delegationLedger.ts`), and `.ninsor/agents/*.md` project preset loading (`agentCatalog.ts`).
3. **Universal Computer Use Subagent, Companion Face Overlay & Official Media Preview (`IMPLEMENTED`, `TESTED`, Read-Only Windows STA `RUNTIME VERIFIED`):**
   - Clean strict boundary separation preserving **`0` `electron` imports in `dist/main/worker.js`**: typed host ports (`src/app/platform/agent/common/contracts/computerUse.ts`, `AgentHostDeps.computerUse`), worker bridge RPC (`workerProtocol.ts`, `workerBridge.ts`, `workerEntry.ts`, `workerClient.ts`, `agentHostAdapter.ts`), and Electron Main Windows engine (`src/app/code/electronMain/window/computerUse/`: `captureService.ts`, `dpiMapper.ts`, `windowsHelper.ts`, `windowsStaScript.ts`, `cursorOverlay.ts`, `floatingMenuWindow.ts`, `overlayBoot.ts`, `interruptMonitor.ts`, `hostAdapter.ts`, `index.ts`).
   - React TSX + TS overlays (zero inline `.html`/`.css` templates): `FloatingCompanion.tsx` (`?view=companion`) + `companionFace.ts` (compact `44×44` rounded-square animated face with zero circles, size-locked dragging via `setBounds` with explicit fixed `44×44` + `setMinimumSize`/`setMaximumSize` + `will-resize` guard preventing Windows DPI creep, smaller eyes with emoji spacing, blinking & global mouse-pointer eye tracking, smiling mouth when working and sad/bejar mouth when idle/stopped, pointer-captured drag-to-move, and live Day/Dark `syncThemePolarity` via `window:set-titlebar-overlay` + `--wb-*` CSS tokens) and `CursorOverlayApp.tsx` (`?view=cursor` click-through pointer SVG rendered via `@app/primitives` `CursorPointerGraphic`), wired via typed preload-allowlisted IPC (`computerUse:companion-*`, `computerUse:cursor-state`, `computerUse:cursor-event`).
   - Windows-style Computer Use Mouse Pointer Schemes (`src/app/platform/agent/common/contracts/cursorThemes.ts`, persisted via `AgentRuntimeConfig.computerUseCursorTheme` in `runtimeConfig.ts` and synced live from `ipc/agent/permission.ts` to `cursorOverlay.ts`): `ninsorAgent` (dedicated agent pointer default), `windowsDefault`, `windowsBlack`, `windowsInverted`, `windowsExtraLarge`, `precisionCrosshair`, and `pointingHand` — rendered strictly as separate compact borderless cards (`border: none`, `box-shadow: none` under **Settings -> Agents -> Computer Use Pointer** in `AgentsComputerUseCard.tsx`, with no dropdown).
   - Running agents / subagents docked cleanly into the Composer activity drawer (`FileChangesComposerBar.tsx`) matching file-changes expand/collapse behavior instead of auto-opening bulky top-of-chat cards (`ChatView.tsx`, `ChatViewScrollStage.tsx`), plus human-readable single-line `UnifiedChatCardToolView.tsx` progress text instead of raw JSON dumps.
   - Workspace editor (`src/app/editor/workspaceTabsController.ts`, `WorkspaceEditorPane.tsx`) and sidepanel file preview (`src/app/workbench/contrib/chat/conversation/src/components/sidepanel/content.tsx`) route images, PDF, audio, video, Office docs, and binaries through `shellfs:read-file-base64` + `@app/platform/files/fileKind` (`isTextEditableKind`, `toPreviewDataUrl`) and official `@app/workbench` `FilePreview`.
   - Windows STA reliability improvements: `Walk-UiTree` scans Taskbar (`Shell_TrayWnd`) alongside the foreground window when no window hint is given, `uia_ocr` captures internal screenshots for WinRT OCR while redacting base64 pixels from text-only models, Turn-1 avoids redundant `cuObserve` when `initialObs` is already present, and cursor-takeover polling arms strictly after pointer dispatch.
   - **Verification Status Split:**
     - `TESTED`: After final code edits, `8` Vitest suites passed (`29/29` tests: `cursorThemes.test.ts`, `agentsComputerUseCard.test.tsx`, `settingsPanel.test.tsx`, `companionFace.test.ts`, `FileChangesComposerBar.test.tsx`, `computerUseSubagent.test.ts`, `computerUseEngine.test.ts`, `workerRuntime.test.ts`), full 5-target `npm run typecheck`, `buildMain` (`5851155 bytes core`, `0 electron imports` in `worker.js`), `build:renderer` (`29419ms`), and all `6` repository gates (`checkAgentBoundary`, `checkArchitecture` across `1836` TS/TSX files, `checkLayerBoundary` across `2142` files, `checkIpcStubs` scanning `624` registered channels, `verifyUiBoundaries`, `checkHardcodedColors` — `exit 0`).
     - `RUNTIME VERIFIED` (read-only desktop probe): Persistent PowerShell STA Win32/UIAutomation helper live execution (`pingOk: true`, `windowCount: 11`, `uiNodeCount: 10`).
     - `NOT RUNTIME VERIFIED` (requires interactive desktop validation by Master dj inside live Ninsor GUI): Live transparent rounded-square companion rendering, global eye tracking, size-locked dragging, smile/sad transitions, Windows pointer theme switching inside Settings + live `CursorOverlayApp` rendering, composer agents drawer expand/collapse, opening images inside live editor, and end-to-end GUI desktop automation (`task.md` §12), plus macOS/Linux adapters (`CU-9`, `PLANNED`).
