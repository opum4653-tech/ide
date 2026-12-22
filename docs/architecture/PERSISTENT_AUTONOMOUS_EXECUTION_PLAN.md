# Persistent Autonomous Agent Execution — Future Architecture Research & Implementation Plan

> Status: **PLANNED / RESEARCH ONLY**  
> Date: 2026-12-22  
> Scope: Ninsor / NinIDE desktop application (`src/app/code/electronMain`, workbench UI, `packages/agent`)  
> This document proposes future work. **No application source code was modified for it, and no persistent-execution capability is claimed to exist.**

Status labels used in this document:

- **IMPLEMENTED** — source exists on the current branch.
- **TESTED** — an automated unit/integration test exists and passes in this workspace.
- **RUNTIME VERIFIED** — observed in a real running packaged/runtime scenario (not claimed here for the new capabilities).
- **PARTIAL** — some building blocks exist, but required behavior is missing or unproven.
- **NOT TESTED** — source exists, but no runtime/automated proof was checked.
- **NOT FOUND** — referenced or expected, but absent in the repository.
- **PLANNED** — proposed by this document only.

All audit findings below come from **source inspection on 2026-12-22**. They are not runtime verification of persistent execution, cloud execution, or reboot recovery.

---

## 1. Executive Summary

Ninsor already has a solid **single canonical Brain** (`BrainAgentController`) and a substantial set of durable building blocks: SQLite-backed goal/task/ops stores, a fenced workflow journal, durable operations and writer-lease stores, session files, workspace checkpoints, rewind snapshots, local authenticated harness HTTP/SSE, billing reserve/settle/release, and a Windows restricted-token/Job-Object sandbox (`winSandbox.exe`).

However, **persistent autonomous execution does not exist today**:

1. The agent runtime is hosted by the Electron app. In Electron, `agentHost` runs in an Electron `utilityProcess` worker that is a child of Electron Main. Closing/quitting the app kills that worker.
2. Closing the last window normally quits the app. The tray exists, but it cannot recreate a destroyed window, and no real window-close background mode exists.
3. The "Keep Running in Background" quit-gate option only waits for in-flight tasks to drain, then exits. It does not continue execution after app exit.
4. On restart, orphan background tasks are **marked failed**, schedules are in-memory and lost, pending permission/question requests are in-memory, and the renderer message queue has a persistence writer but its hydration function has no caller.
5. There is **no independent background host**, **no cloud worker/control plane in this repository**, and no cloud provider adapter or launch path. `docs/NINIDE.md` line 511 cites `cloudExecution.ts`, but that file is **NOT FOUND**.

The recommended architecture keeps **one Brain implementation** and changes **where the canonical runtime host process lives**:

- **A. Window-close persistence:** Electron Main stays alive with the canonical runtime (main process or its existing worker) in the tray, with window close prevented/hidden rather than destroyed.
- **B. App-exit persistence:** a per-user independent **Background Host** process owns the same canonical `agentHost` + `BrainAgentController` runtime; the desktop app becomes an authenticated client and can exit/reopen without killing execution. A Windows Service is evaluated and **not recommended as the primary execution host** because of Session 0, profile, desktop, credential, and workspace-access problems; a per-user auto-start host is recommended.
- **C. Cloud persistence:** headless workers run the **same canonical runtime code** in an isolated cloud workspace. A control plane owns task queueing, leases/fencing, artifact/workspace sync, and billing; no parallel Brain or reasoning engine is created.

Reliable continuity requires a durable task lifecycle, write-ahead tool-intent journal with verification-before-retry, fencing leases, explicit `waiting_approval` / `waiting_input` / `recovering` states, and a safe workspace synchronization contract.

---

## 2. Existing Architecture Audit (with source references)

### 2.1 Unified Brain and canonical runtime

| Area | Evidence | Status |
|---|---|---|
| Canonical controller | `src/app/code/electronMain/host/agent/brain/controller/agentController.ts` defines `BrainAgentController` with signal lane, goal store, task graph, background tasks, schedules, subagents, plan approval, expected replies, critic gate, playbooks, task notes, history archive, delegation ledger, tool receipts, context pins, pipeline. | **IMPLEMENTED**, covered by tests in `host/agent/brain/test` (e.g. `brainPhaseFive.test.ts`, `deerflowParity.test.ts`, `turnEfficiencyBenchmark.test.ts`), **NOT RUNTIME VERIFIED** for persistence scenarios. |
| Brain factory / storage | `src/app/code/electronMain/host/agent/brain/index.ts` exposes `getBrainController()`; `runtimeStore.ts` describes `BrainStorageBundle` backed by SQLite `piHome()/app.sqlite`. | **IMPLEMENTED**. |
| Boot recovery | `agentController.ts` `bootRecover()` calls `backgroundTasks.adoptOrphanTasksOnBoot()` only. | **PARTIAL** — recovery marks orphans failed, it does not resume. |
| Provider boundary | `src/app/code/electronMain/host/agent/providers/nativeProvider.ts` adapts canonical `agentHost` / `BrainAgentController` to `IAgentRuntimeProvider`; `agentSlot/slotManager.ts` hosts the swappable agent slot in Electron Main. | **IMPLEMENTED**. |
| Runtime process in Electron | `agentSlot/workerClient.ts` `shouldUseAgentWorkerProcess()` returns true for Electron by default unless disabled; it forks `worker.js` through Electron `utilityProcess` and exposes `workerAgentProxy.ts`. `host/agent/ipc/agentHostProxy.ts` switches between direct `agentHost` and worker proxy. | **IMPLEMENTED** — worker is an Electron child process, **not independent**. |
| Portable engine | `packages/agent/src/engine.ts` (`PortableAgentEngine`), `taskLedger.ts`, `ports.ts`, `protocol.ts`. | **IMPLEMENTED**, but it is **not** the canonical path used by `nativeProvider` (that uses `agentHost` / Brain). Treat as an optional portability building block, not a second Brain. |

### 2.2 Process and app lifecycle

| Area | Evidence | Status |
|---|---|---|
| Window creation | `window/mainWindow.ts` creates a sandboxed renderer (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webviewTag: false`). | **IMPLEMENTED**. |
| Close behavior | `bootstrap/appLifecycle.ts` `window-all-closed` quits unless `isBackgroundDraining()` is true. In `electronMain/index.ts`, `isBackgroundDraining: () => slotManager.isBusy()`. | **PARTIAL** — busy state can delay quit, but no tray-sustained background session. |
| Quit gate | `host/agent/composition/lifecycle/quitGate.ts` registers the one `before-quit` handler; offers Force Quit / Keep Running in Background / Cancel. "Keep Running in Background" closes the window, drains active tasks, then disposes and exits. | **PARTIAL** — finishes current work, does not survive app exit. |
| Tray | `window/tray.ts` installs tray with Open/Quit; `showWindow()` returns if `getMainWindow()` is null. Installed from `electronMain/index.ts` in `onWindowCreated`. | **PARTIAL** — tray cannot reopen a destroyed window. |
| Worker shutdown | `agentSlot/workerClient.ts` `dispose()` sends `shutdown`, waits 2 s, then kills the utility process. | **IMPLEMENTED** — ends execution. |
| Single instance | `bootstrap/appLifecycle.ts` handles `second-instance` by focusing existing windows and calling `onSecondInstance`. | **IMPLEMENTED**; not a host-reconnection mechanism. |

### 2.3 Storage, task state, workflow, sessions, checkpoints

| Area | Evidence | Status |
|---|---|---|
| SQLite runtime store | `src/app/code/electronMain/host/agent/brain/runtimeStore.ts` (`piHome()/app.sqlite`) bundles workflow journal, thread state, signal queue, brain ops, memory, etc. | **IMPLEMENTED**. |
| Goals | `brain/goal/goalStore.ts` `DurableGoalStore` with CAS revisions on thread state. | **IMPLEMENTED**. |
| Task graph / ledger | `brain/workflows/taskGraph.ts` `TaskGraphStore` + `TaskLedger` adapter; `packages/agent/src/taskLedger.ts`. Brain artifact files under `brain/<sessionId>/` (`ipc/brainArtifacts.test.ts` covers escapes). | **IMPLEMENTED**. |
| Durable workflow journal | `packages/runtime/storage/src/sqlite/workflowJournalStore.ts` (`WorkflowJournalStore`) with run status, active step, generation fencing, state patches/checkpoints; `brain/workflows/workflowEngine.ts` (`DurableWorkflow.start` / `resume`). | **IMPLEMENTED** as reusable primitive; **not wired as the top-level execution recovery for every prompt**. |
| Writer lease / durable operations | `packages/runtime/storage/src/sqlite/coordination.ts` exposes `WriterLeaseStore` (name, ownerId, fencing token, TTL, renew/release) and `DurableOperationStore` (`pending/running/succeeded/failed`, idempotency key, attempt, fencing token, result/error). | **IMPLEMENTED** as reusable primitives; not used to coordinate desktop/background/cloud execution. |
| Background task records | `brain/controller/backgroundTasks.ts` persists task record via `opsStore`, but `AbortController`s are in memory. `adoptOrphanTasksOnBoot()` marks leftover active tasks `failed` with "interrupted when App closed before completion". | **PARTIAL** — durable record, non-resumable execution. |
| Schedules | `brain/controller/scheduleRunner.ts` uses in-memory `Map` + unref'd `setTimeout`. | **PARTIAL** — lost on restart. |
| Pending approvals/questions | `host/agent/mainAgent/core/stateShape.ts` `AgentHostState.pendingUiRequests: Map<...>` holds resolvers in memory. | **PARTIAL** — lost on restart. |
| Pi sessions | `host/agent/sessions/sessionStore.ts` uses `@earendil-works/pi-coding-agent` `SessionManager`, persists session JSONL under `piSessionDir(cwd)` and loads sessions without replaying historical entries as live events. Uses `proper-lockfile`. | **IMPLEMENTED** for conversation files; runtime handles are in-process. |
| Rewind snapshots | `host/agent/sessions/rewindSnapshot.ts` stores per-tool file snapshots in SQLite blob store and restores by prompt id; `restoreFileSnapshots` writes files one-by-one. | **PARTIAL** — not crash-transactional/atomic, restore by prompt rather than transaction log. |
| Workspace checkpoints | `ipc/checkpoints.ts` saves dirty text files under `piHome()/checkpoints/<sessionId>` (caps: ≤60 files, 256 KB/file, 2 MB total, 30/session; workspace path validation). | **PARTIAL** — manual text-file snapshot, not automatic pre-task/pre-tool checkpoint. |
| Renderer message queue | `workbench/browser/stores/messageQueueStore.ts` persists per-session items via `storage:renderer-write/list/remove` namespace `message-queue.v1`. `hydrateMessageQueue()` is defined but a repository-wide search found **no caller**. Items live in the renderer and are sent after the assistant finishes. | **PARTIAL** — write-only persistence; copy inside renderer, not the canonical host. |

### 2.4 Transport, IPC, auth, security

| Area | Evidence | Status |
|---|---|---|
| Harness server | `src/app/code/electronMain/harness/harnessServer.ts` serves loopback HTTP + WebSocket/SSE (`/api/*`, `/api/events.mux`, `/api/events.host`, `/api/respond`) with token auth and `timingSafeEqual`; SSE cursor/resume token support; runs inside Electron Main and stops on app exit. | **IMPLEMENTED** as local API; **not persistent** across app exit. |
| Renderer IPC | `electronPreload/index.ts` allowlist of channels (contextBridge); main handlers in `electronMain/ipc/*`. | **IMPLEMENTED**. |
| Worker IPC | `agentSlot/workerProtocol.ts` defines typed messages (`invoke`, `resolve`, `event`, `bridgeInvoke`, `shutdown`, `fatal`); `workerEntry.ts` sanitizes clone values and bridges only allowlisted ops (`casdoorResource`, `externalBrowserAction`, `openExternal`, `appRelaunch`, `quitConfirm`). | **IMPLEMENTED**. |
| Secrets / auth bridge | `agentSlot/workerBridge.ts` propagates Casdoor status and access token from Main to worker; `safeStorage` is passed through Main platform handlers. | **IMPLEMENTED**; persistence across app exit via independent host is **PLANNED**. |
| Windows sandbox | `resources/windowsSandbox/windowsSandbox.cs` creates a restricted token (`CreateRestrictedToken`, `CreateProcessAsUserW`) and Job Object (`KILL_ON_JOB_CLOSE`, memory/process/time limits, UI restrictions). `deepseek/windowsSandbox.ts` resolves/builds `winSandbox.exe`; `deepseek/subprocessRuntime.ts` treats `winSandbox:` failures as fatal and fail-closed. | **IMPLEMENTED**, covered by guard tests (`securityPrivacyMcp.test.ts` checks sandbox argv); **NOT RUNTIME VERIFIED** here for a background host. |
| OS process ownership | Tool subprocesses are children of the runtime host; Job Object `KILL_ON_JOB_CLOSE` ties sandboxed tools to host lifetime. | **IMPLEMENTED** for current runtime. |
| Billing / credit metering | `host/agent/mainAgent/core/billingPolicy.ts` gates enterprise metered gateway providers (only when signed in and `APP_CASDOOR_RESOURCE_API_URL` is set), using Casdoor resource adapter reserve/settle/release per turn; `casdoor/casdoorResourceCredits.ts` wallet operations. Works from worker via main bridge. | **IMPLEMENTED** for turns; does not yet enforce cross-process/restart task budgets. |

### 2.5 Cloud / backend

| Area | Evidence | Status |
|---|---|---|
| Cloud execution contract file | `docs/NINIDE.md` line 511 references `src/app/code/electronMain/host/agent/brain/controller/cloudExecution.ts`. Glob/search found **no such file**. `docs/NINIDE.md` line 103/483 also says cloud execution has no provider or launch path. | **NOT FOUND** (documentation mismatch; treat cloud as absent). |
| Backend server in repo | Repository root contains `src`, `packages`, `resources`, `scripts`, `docs`; no server/cloud service package was found. Remote backend exists only as external Casdoor/resource API configured by env (`APP_CASDOOR_*`, `APP_CASDOOR_RESOURCE_API_URL`). | **NOT FOUND** in this repo. |

---

## 3. Existing Capabilities vs Missing Capabilities

### Present and reusable

- One canonical Brain (`BrainAgentController`) and `agentHost` execution pipeline.
- SQLite durable stores, workflow journal with generation fence, task graph/goals, `WriterLeaseStore`, `DurableOperationStore`.
- Persisted Pi session files and rewind snapshots.
- Loopback authenticated harness with SSE resume cursors.
- Windows sandbox executable and fail-closed subprocess handling.
- Billing reserve/settle/release adapters.
- Renderer queue with reorder/pause/send-now (drag reorder by handle implemented; existing tests pass; UI runtime not verified in this task).

### Missing or incomplete

1. No headless independent host; `worker.js` is an Electron child that dies with Main.
2. No close-to-tray behavior that preserves runtime; tray cannot recreate window.
3. No durable task execution record/state machine spanning all statuses.
4. No execution resume: orphan tasks become `failed`; in-flight model/tool calls have no recovery checkpoint.
5. Schedules, pending approvals/questions, and renderer queues are not recoverable across restart.
6. No side-effect verification-before-retry; tool execution is not idempotent by design.
7. No cross-process workspace ownership/fencing; no cloud/local synchronization.
8. No host authentication/pairing for desktop↔background host, no cloud auth/task queue/worker orchestration.
9. No task-level budget, wall-clock or cumulative cost cap.
10. No cloud runtime/provider code in this repository.
11. Manual checkpoints/rewind are not atomic and not tied to tool intents.

---

## 4. Current Execution Lifecycle

Source-inspected flow today (single desktop app):

1. Renderer sends prompt over preload IPC to Main (`host/agent/ipc/promptCycle.ts`, `ipc/lifecycle.ts`).
2. Main's canonical provider (`nativeProvider`) calls `agentHost`; by default in Electron this is proxied by `workerAgentProxy` to `utilityProcess` worker (`worker.js`), which runs `agentHost` + `BrainAgentController` and Pi session runtime.
3. Brain pipeline/processors run in the worker, with storage in SQLite `app.sqlite`, session JSONL in `piSessionDir`, checkpoints under `piHome()/checkpoints`, rewind snapshots in SQLite.
4. Tool calls execute inside the worker host. Shell subprocesses are confined through `winSandbox.exe` when applicable.
5. Events stream to Main and renderer; UI questions/approvals stay as in-memory pending resolvers in `AgentHostState.pendingUiRequests`.
6. Renderer queues follow-up messages in Zustand; after a turn finishes, the renderer pops the next non-paused item and sends it as a new prompt.
7. On window close, `window-all-closed` may let in-flight tasks finish while busy, then quits. On app quit, the quit gate waits or kills, `workerClient.dispose()` sends `shutdown` then kills after 2 s, stores are disposed, harness stops.
8. On next launch, `bootRecover()` marks orphan background tasks `failed`; nothing resumes automatically.

**Result:** execution is tied to a live Electron app and to the renderer for queued follow-ups.

---

## 5. Proposed Future Architecture

Keep **one canonical runtime codebase** (`agentHost` + `BrainAgentController` + existing Brain pipeline/processors/tools) and package it as the **Execution Host** in three placements:

| Placement | Process | Lifetime | Brain implementation |
|---|---|---|---|
| A. Local window closed | Electron Main + existing runtime worker (hidden window, tray) | Until app quits or tasks end per user setting | Same canonical host |
| B. Local app exited | Independent per-user Background Host process | Across Desktop exit, user logoff/reboot recovery via auto-start | Same canonical host module |
| C. Cloud | Isolated cloud worker running the same headless host package | Across local shutdown/disconnection | Same canonical host module |

Supporting components (**all PLANNED**):

- **Execution Host service layer**: thin supervisor around `agentHost`/Brain that loads a `PersistentTaskRecord`, reconstructs session/context, runs turns through the canonical pipeline, journals checkpoints and tool intents, and exposes a versioned host API.
- **Task Store** (SQLite, additive tables in `app.sqlite` or a sibling `execution-host.sqlite`): tasks, attempts, tool intents, approvals, event log, workspace leases.
- **Host Client** in Desktop: a transport adapter behind the existing `AgentHostFacade`/provider boundary so UI code does not know whether the host is in-process, in worker, local background host, or cloud.
- **Host transport**: named pipe (Windows) with current-user ACL + per-install pairing secret; authenticated loopback HTTP/SSE remains for compatibility; cloud uses HTTPS/WSS + OIDC/Casdoor token.
- **Reconnection/event log**: monotonic per-task sequence plus durable event tail, compatible with the existing harness `sinceSequence` / `resumeToken` pattern.
- **Control plane (cloud only)**: queue, leases/fencing, worker registration, artifact/workspace synchronization metadata, billing usage records.

Non-negotiable rule: all hosts import the **same** canonical Brain package/module. The host only supplies runtime ports (workspace root, approval provider, model credentials, sandbox, event sink, storage). No new planning/reasoning loop, prompt pipeline, or provider-specific brain is allowed.

---

## 6. Local Background Execution Design (Scenario A — Window Closed)

### Design

- **Why:** Users expect closing the window to hide UI while active agents keep working locally.
- **Reuse:** `bootstrap/appLifecycle.ts`, `window/mainWindow.ts`, `window/tray.ts`, `host/agent/composition/lifecycle/quitGate.ts`, existing runtime worker (`agentSlot/workerClient.ts`).
- **Modify (planned):**
  - In `mainWindow.ts`/`index.ts`, intercept `close` when background execution is allowed and at least one task is active (or user enabled "Keep running when window closes"): prevent default, hide window, keep Main + worker alive.
  - Make tray `showWindow` create a new window if the existing window was destroyed, and reattach renderer to current session/events.
  - `window-all-closed` must check background-host/active-task policy, not only `slotManager.isBusy()`.
  - Update quit gate wording/behavior: window close ≠ app exit. App exit is explicit tray Quit/menu/OS quit.
  - Tray menu shows active task count, status, quick Pause/Cancel/Open.
- **New:** a small `BackgroundExecutionPolicy` (settings + active task state) and reconnect state in renderer (load running sessions from host on startup).
- **Risks:** hidden Electron apps still use RAM; renderer destruction must not own queue state; user confusion between close and quit; Windows shutdown/logoff must not silently kill active work without checkpoint (covered by Phase 1/4).
- **Testing:** unit tests for close interception and tray menu; Electron integration test with Playwright/Spectron-style launch: start task, close window, verify task continues, reopen from tray, verify live events; verify explicit Quit prompts as today.

**Status:** **PLANNED**.

---

## 7. Independent Background Host Design (Scenario B — App Exited)

### Windows Service vs per-user background process

| Criterion | Windows Service (LocalSystem / service account) | Per-user user-session host (recommended) |
|---|---|---|
| Workspace access | Different profile; mapped drives, user ACLs, OneDrive/network paths break or need credentials | Full access to user's authorized workspace files and mapped drives |
| Desktop / interactive tools | Session 0 has no interactive desktop; GUI/browser/PTY tools fail | Runs in user session; interactive tool support is possible |
| Secrets | DPAPI user scope not available for user's credentials; storing user OAuth tokens is hard | DPAPI / safeStorage-equivalent user scope; existing Casdoor token flow can be re-established |
| Terminal / environment | User env vars, PATH, toolchains (node, git) missing | User environment available |
| Process supervision | Strong OS supervision, auto-start at boot | Auto-start at user logon (Task Scheduler "At log on" / Startup), watchdog/restart needed |
| Sandbox compatibility | `winSandbox.exe` can run, but child inherits wrong user/profile | `winSandbox.exe` restricted token runs as the user as today |
| Security | Service running as user/LocalSystem is a high-value target | Single-user, lower privilege, per-user pipe ACL |
| Complexity | Needs installer, service account, IPC broker into user session | Simple single-instance host executable launched at logon |

**Recommendation:** use a **per-user Background Host**, not a Windows Service, as the execution owner. A Windows Service can later serve only as a watchdog/auto-updater if needed, never as the primary tool execution context. Document that agent execution stops if the user logs off or the machine shuts down; Phase 4 handles recovery-on-next-logon, not live continuation during shutdown.

### Design

- **Why:** Continue local execution when Desktop exits.
- **Reuse:** canonical `agentHost`/Brain modules, `utilityProcess` worker code adapted into a standalone entry point (plain Node/Electron runtime binary or packaged headless entry), `winSandbox.exe`, `WriterLeaseStore`, `DurableOperationStore`, harness authenticated transport model, billing adapters.
- **Modify (planned):** factor Electron-specific platform dependencies out of the host boundary so the host can run without Electron Main. Main sends credentials/auth snapshots through a secure channel instead of direct in-memory bridge. Tools needing desktop/UI must declare dependency and fail gracefully in headless mode.
- **New:** `BackgroundHost` executable/entry:
  - Single instance per user; listens on named pipe `\\.\pipe\ninsor-host-<userSidHash>` with DACL restricted to current user.
  - Pairing: random 256-bit secret generated at first run, stored DPAPI-protected; Desktop proves identity on connect; host rejects other users/processes.
  - Hosts execution registry and the canonical host module; runs tasks independently of renderer.
  - Auto-start at user logon (Task Scheduler task or startup entry), plus "Start host when Ninsor runs" lazy start.
  - Parent of sandboxed tool processes; forced Job Object cleanup on host crash is expected fail-closed behavior.
  - Control API: start task, send prompt/queue item, pause/resume/cancel, approve/deny, answer question, list tasks, subscribe events with resume cursor.
  - Safe shutdown: stop accepting tasks, checkpoint active turns, mark states, release leases; never claim success without verification.
- **Desktop behavior on exit:** if host is running with active tasks, exit UI only; tasks stay in host. If no separate host is installed, fall back to Scenario A or explicit stop/queue prompt.
- **Risks:** IPC spoofing, DPAPI availability, orphan host after update, version skew between Desktop and host, Windows named-pipe edge cases, antivirus/EDR blocking background launch.
- **Testing:** protocol contract tests; security tests for wrong-user/wrong-token connections; integration test that fully exits Electron and verifies a long-running task finishes; host crash/restart test with lease takeover; version-skew handshake tests.

**Status:** **PLANNED**.

---

## 8. Windows Restart and Recovery Design (Scenario B/C continuity)

- **Logon recovery:** host starts at logon; scans durable tasks in `running`/`recovering` states; attempts lease claim with new fencing token; runs recovery protocol (`reconcile`), then resumes from last verified checkpoint or marks `failed`/needs attention with a clear reason.
- **Unexpected host/app crash:** lease expires (TTL); next host instance reclaims; stale writer with old fencing token is rejected by every state mutation and workspace commit.
- **Windows shutdown/reboot:** OS sends session-end; host gets a short shutdown budget to checkpoint and mark `paused`/`queued` (never fake `completed`). If killed hard, standard crash recovery applies on next logon.
- **Network loss:** mark affected provider calls `recovering`; do not replay non-idempotent tools; retry model turn only when safe and bounded by retry policy.
- **Testing:** fault-injection at every checkpoint boundary; VM tests for logoff, force kill, and reboot; verify no duplicate side-effect execution via idempotency/receipts.

**Status:** **PLANNED**.

---

## 9. Cloud Persistent Execution Design (Scenario C)

### Recommended shape

- **Control plane (new backend service, not in this repo today):** task queue, lease/fencing authority, worker registry and heartbeats, task-event log, artifact/workspace metadata, billing usage ledger integration.
- **Cloud worker (new deployment using existing canonical runtime code):** containerized headless host running the same canonical `agentHost`/Brain module with cloud ports (cloud workspace mount, object storage for checkpoints/sessions, sandboxed exec, no desktop dependencies). Workers are stateless except for claimed task checkpoints; state is written to durable cloud storage before acknowledgments.
- **Workspace:** isolated per-task git repository clone or worktree on persistent volume; cloud never edits the user's local folder directly. Results sync via git branch/commit/bundle (Section 12).
- **Auth:** re-use Casdoor identity/tenant context where enterprise-signed-in; short-lived task-scoped tokens for workers; model calls go through the existing server-managed gateway/billing path or user-provided provider credentials delivered as scoped secrets, never printed to logs.
- **Usage:** reserve credits/cost budget before each turn/tool class; settle on completion; release on failure; hard cap cancels task and notifies user.
- **Why:** continue after user's computer is off.
- **Reuse:** canonical Brain, goal/task stores schema semantics, workflow journal concepts, billing policy shape, sandbox design adapted to container isolation, harness resume-cursor patterns.
- **Modify (planned):** extract host-portable runtime package from Electron Main; make provider auth/billing adapters transport-neutral.
- **New:** control plane, worker image, workspace sync service, cloud task API/UI.
- **Risks:** this is the largest cost/complexity item; data residency/secrets; repo size/network sync; provider egress; multi-tenant isolation; undocumented `cloudExecution.ts` must not be presented as existing.
- **Testing:** local docker-compose control plane + worker integration tests; worker kill/resume; duplicate delivery; billing reserve/settle/release reconciliation; tenant isolation tests; no-desktop-shutdown test against deployed staging only when infrastructure exists.

**Status:** **PLANNED**; cloud runtime/provider/control plane **NOT FOUND** in current source.

---

## 10. Unified Brain Integration

Rules:

1. `BrainAgentController` and `agentHost` remain the **only** Brain/decision path.
2. A `RuntimeHostPort` abstraction is added around externalities: workspace I/O, tool execution/sandbox, model invocation, approval/question interaction, credentials, event sink, storage. `BrainAgentController` is not forked per environment.
3. `nativeProvider` becomes a provider adapter over either local host or host client; UI slot manager remains unchanged conceptually.
4. Cloud worker imports the same workspace package (pnpm workspace package), built from the same source revision as Desktop; protocol includes a host/Brain build version handshake.
5. Explicitly forbidden: cloud-specific system prompt/planner, separate task orchestrator that makes model decisions, portable-engine copy used as a second brain in parallel with `BrainAgentController`.

**Reuse:** existing `agentHost` modules, brain pipeline, tools, sessions. **Modify:** decouple Electron imports and add host port interfaces. **New:** packaging/version negotiation only. **Risks:** accidental duplicated logic during extraction; regressions in tool contexts. **Tests:** golden-turn tests run against in-process, local host, and fake cloud transport to assert identical Brain pipeline decisions/events.

**Status:** **PLANNED**.

---

## 11. Task Persistence and Recovery Design

### Task state lifecycle (durable record)

States: `queued` → `running` → one of `waiting_approval`, `waiting_input`, `paused`, `recovering`, `completed`, `failed`, `cancelled`; `recovering` can return to `running`, `waiting_*`, `failed`, or `cancelled`. Every transition is appended to the durable event log with sequence, timestamp, attempt, and actor.

Durable task record fields (planned table): `taskId`, `sessionId`, `workspaceId`/`cwd`, original user prompt (immutable), queue position/order, model/provider/thinking settings, status, priority, lease owner/fencing token, budget/token/cost counters, checkpoint pointer, pending approval/question id, attempt count, created/updated timestamps, error classification, parent/child task links.

### Checkpointing and side effects

- **Checkpoint boundary:** after each completed tool call, after each model response persisted to session file, before starting any side-effecting tool, and on pause/cancel/shutdown.
- **Write-ahead tool intent:** before executing a tool with side effects, record intent with idempotency key, tool name, normalized args hash, workspace snapshot reference, expected effect. After completion record receipt and verification result.
- **Recovery protocol:** for an intent left `pending`/`running` at crash, enter `recovering`; inspect actual world state (file hash/content, git status, command receipt, process/log artifact) before deciding:
  - verified applied → record success, continue;
  - verified not applied → safe retry only if tool marked retry-safe;
  - uncertain (network/external side effect, partial multi-file edit) → mark task `waiting_input`/`failed` with explicit state; **never blindly retry**.
- **Model turns:** reconstruct from persisted Pi session + checkpoint state; in-flight model calls at crash are re-issued only as a new attempt with checkpointed context; cost already reserved is reconciled via existing reserve/settle/release pattern.
- **Approvals/questions:** persist requests with id and payload before presenting; on recovery surface the same pending request; default deny on unknown expiry.
- **Schedules:** persist schedule specs in SQLite and re-arm on host boot; fire based on next-run timestamp.
- **Queued messages:** move canonical queue ownership from renderer to host/task service; renderer only sends commands. Reuse `messageQueueStore` UI shape and migrate persisted `message-queue.v1` entries on first host start (renderer currently writes them but doesn't hydrate them).
- **Safe retry/idempotency:** reuse `DurableOperationStore` (idempotency key + attempt + fence) and `WriterLeaseStore`; add idempotency to tool intents and billing keys.
- **Cancellation/pause/resume:** cooperative at checkpoints; cancel aborts model call/subprocess and records `cancelled`; pause finishes current atomic tool or halts at next safe boundary.

**Reuse:** `DurableOperationStore`, `WriterLeaseStore`, `WorkflowJournalStore`, session files, rewind snapshot store, `BrainOpsStore`, durable goals/task graph. **Modify:** Brain/tool execution wrapper to write-ahead intents and checkpoints. **New:** task state store/schema + recovery coordinator. **Risks:** missing idempotency for shell commands/network calls; checkpoint size; SQLite contention between Desktop/host; schema migration. **Testing:** crash-fault injection before/after every checkpoint boundary; duplicate side-effect assertions; state-machine exhaustive tests; schedule/approval/queue restart tests.

**Status:** **PLANNED**.

---

## 12. Workspace Synchronization and Conflict Management

- **Ownership:** exactly one active writer per workspace/task via `WriterLeaseStore` (lease name = workspace id/task id) with fencing token validated before every commit/checkpoint.
- **Local:** background host uses the same workspace folder when Desktop is not running tasks; if Desktop also has a task on the same workspace, enforce per-workspace writer lease or isolate in a git worktree. Add advisory lock file only as an additional guard; SQLite lease is the authority.
- **Cloud isolation:** each cloud task runs on its own branch/worktree (reuse git tooling in `host/agent/tools/git/worktrees.ts` and worktree IPC patterns). Cloud never writes directly to local folder.
- **Sync protocol:** local and cloud exchange git commits/bundles (or object storage artifacts for non-git workspaces). Require clean base commit or explicit recorded local dirty snapshot; detect divergence before apply.
- **Conflict rule:** if local workspace changed after cloud task base or cloud branch does not fast-forward local, stop and present conflict review. **Cloud must never silently overwrite newer local changes.** No auto-merge for conflicting same-file edits without user approval.
- **Atomic writes:** write file to same-directory temp + fsync + rename for snapshots/restores; make checkpoint restore idempotent/transactional (currently `rewindSnapshot.restoreFileSnapshots` writes/removes per file and is not atomic).
- **Terminal ownership:** PTY/background processes are owned by the host that started them, tagged with taskId; Desktop reconnect attaches as viewer/controller, never adopts a foreign process silently.
- **Permissions:** host enforces workspace boundary checks (reuse `isWithinWorkspace` patterns and policy) and existing tool access levels; cloud workspace tokens scoped to one repo/prefix.
- **Testing:** concurrent writer fencing tests, cloud-overwrites-local rejection tests, dirty-tree sync tests, atomic restore crash tests, worktree cleanup tests.

**Status:** **PLANNED** (existing reusable git worktree/snapshot pieces noted).

---

## 13. Security and Permission Architecture

- **Process isolation:** keep renderer sandboxed; keep agent runtime out of renderer; Background Host is per-user normal process; tools run through `winSandbox.exe` (restricted token + Job Object) as today, even from the background host. Cloud workers use container isolation plus non-root user and network policy.
- **Desktop↔Background Host auth:** named pipe DACL = current user SID only; per-install pairing secret protected with DPAPI; handshake nonce/HMAC or bearer over pipe; reject remote connections. No unauthenticated localhost port.
- **Transport:** preserve loopback harness token style (`timingSafeEqual`) where HTTP/SSE is used; use TLS/WSS for cloud; rotate host tokens on restart.
- **IPC contracts:** allowlisted channels as in preload/worker protocol; strict schema validation and size limits; no arbitrary eval/method names (replace generic `casdoorResource` method lookup with explicit allowed method map during extraction; avoid `proxy` catch-all for host API).
- **Secrets:** keep API keys/OAuth tokens in Main/safeStorage or host DPAPI store; send short-lived tokens over authenticated channel; never persist raw access tokens in task records/logs. Scrub tool output (existing secret scrubber).
- **Cloud:** separate tenant/workspace namespaces, encrypted storage, secret injection per run, no cross-task filesystem mounts; audit log of approvals.
- **Resource limits and shutdown:** per-task CPU/RAM/wall-clock/token/cost caps; sandbox already supports time/memory limits; host graceful shutdown checkpoints; unexpected termination kills sandboxed job children via Job Object; Desktop never leaves an unkillable helper.
- **Billing/provider failures:** reserve before billable model call, settle only on verified completion, release on failure/cancel using existing idempotency keys; enforce tenant kill switch/quota from Casdoor policy (`casdoorResourcePolicy.ts` has runtime kill switch/quota/model allowlist checks); provider outage transitions task to `recovering`/backoff, not silent retry loop.
- **Testing:** wrong-user pipe connection, stale token, replayed message, path traversal, secret leakage scan of logs/task DB, sandbox escape regression tests, kill-switch and budget cutoff integration tests.

**Status:** **PLANNED** (sandbox and auth primitives already exist).

---

## 14. Resource and Billing Management

- **Per-task quotas:** max turns, max wall-clock, max tokens, max cost/credits, max concurrent tool processes, max output size; user-configurable and admin-policy capped.
- **Why:** persistent execution can otherwise run unbounded while unattended.
- **Reuse:** `billingPolicy.ts` reservation lifecycle, Casdoor resource credits, sandbox Job Object limits, cancellation hooks.
- **Modify (planned):** reservation must survive process restart (store reservation key and turn/attempt in task record; reconcile with provider/billing ledger on boot rather than only per-process closure). 
- **New:** budget governor in the host that checks before each model/tool step and pauses task when cap hit; usage ledger keyed by `taskId` + `attempt` + `idempotencyKey`.
- **Cloud:** control plane enforces per-tenant quotas and tracks worker usage; settlement idempotent on retries.
- **Risks:** double charging after crash if settle is retried; local-only providers (`ollama`, etc.) are unmetered by design; provider outage during settle needs reconciliation job.
- **Testing:** simulated provider cost accounting; kill process after reserve before settle and verify reconciliation; budget cap stops task; no overrun under concurrent tasks.

**Status:** **PLANNED** (base billing exists for single-process turns).

---

## 15. UI/UX Integration

- **Clear mental model:**
  - Window Close with background enabled: hides UI, task continues locally, tray icon shows active state.
  - Application Exit ("Quit Ninsor"): exits UI; if Background Host has active tasks, show "Tasks continue in background host" and provide explicit "Stop tasks and quit".
  - Background Execution: tasks listed in a global "Tasks" indicator showing host = This PC (background) and status.
  - Cloud Execution: explicit per-task/per-workspace cloud option with workspace sync and cost estimate; clear cloud badge and cancel control.
- **Reopen/reconnect:** on app start, host client discovers active tasks and streams live events using a persisted cursor; no blank session until reload.
- **Task actions:** pause, resume, cancel, retry-after-failure, approve/deny, answer agent question, open workspace, inspect logs/checkpoints.
- **Notifications:** tray tooltip/menu, Windows toast when task needs approval/input, completes, fails, or hits budget cap.
- **Offline/Cloud:** sync state, conflict dialog (never auto-overwrite), branch preview.
- **Reuse:** existing conversation UI and Queued Messages card (now with drag handle reordering), composer, status indicators, search/overlays; add host status strip and task center. Queue operations send commands to host instead of mutating renderer-only state once host owns tasks.
- **Testing:** component tests for badges/dialogs; integration tests for close/reopen reconnect, pending question restore, and distinction between close/exit/cloud.

**Status:** **PLANNED** (existing UI components reusable; drag reorder implemented and unit-tested but not visually verified here).

---

## 16. API and IPC Contracts (planned, versioned)

Desktop ↔ local host (named pipe preferred; frame = length-prefixed JSON with `protocolVersion`, `requestId`, `method`, `payload`):

- `host.hello` → `{ hostVersion, brainVersion, protocolVersion, capabilities, instanceId }` plus auth challenge.
- `task.submit` `{ sessionId, workspaceId, prompt, model, queueOrder?, clientRequestId }` → `{ taskId }`; idempotent by `clientRequestId`.
- `task.list` `{ filter? }`, `task.get` `{ taskId }`.
- `task.control` `{ taskId, action: "pause" | "resume" | "cancel" | "retry" }`.
- `queue.enqueue/update/reorder/remove/setPaused/sendNow` `{ sessionId, itemId, from?, to? }`.
- `interaction.respond` `{ requestId, taskId, response }` (approval/question).
- `approval.list` `{ taskId? }`.
- `events.subscribe` `{ sinceSequence?, taskId? }` → SSE-like stream frames `{ sequence, taskId, sessionId, type, data }`.
- `workspace.syncStatus`, `sync.preview/apply` (cloud branch integration).

Cloud host/control-plane API: same task/interaction/event concepts over HTTPS/WSS; `POST /tasks` (idempotent), `GET /tasks/{id}`, `POST /tasks/{id}/control`, `GET /events?since=`, worker internal `POST /workers/claim`, `POST /workers/{id}/heartbeat`, `POST /tasks/{id}/checkpoint`, `POST /tasks/{id}/complete|fail`.

Error model: typed codes (`UNAUTHORIZED`, `VERSION_UNSUPPORTED`, `TASK_NOT_FOUND`, `LEASE_LOST`, `WORKSPACE_CONFLICT`, `BUDGET_EXCEEDED`, `RECOVERY_REQUIRES_INPUT`) with retryable flag. All mutating requests accept an idempotency key.

Compatibility: host API version negotiation rejects incompatible major versions; Desktop shows "host update required"; event log schema versioned for additive fields.

**Testing:** schema contract tests shared between client/server; idempotency tests; cursor resume tests; version-skew tests.

**Status:** **PLANNED**.

---

## 17. Testing and Verification Strategy

1. **Unit tests:** task state machine, lease/fencing (`WriterLeaseStore`), durable operations, recovery decision table, sync conflict rules, budget governor.
2. **Contract tests:** host protocol schema, event frames, idempotency, error codes, auth handshake.
3. **Process integration tests (Windows):**
   - close window while task runs; reopen from tray; events resume;
   - full Electron exit while local host continues; restart Electron and reconnect;
   - host kill/crash mid-tool with fault injection before/after every side effect; verify no duplicate writes/commands;
   - logoff/reboot in a disposable Windows VM; recovery on logon.
4. **Security tests:** pipe ACL wrong user, unauthorized client, replayed token, sandbox escape checks, secret redaction, approval restore.
5. **Cloud tests (when infrastructure exists):** worker interruption, queue redelivery with fences, workspace conflict/no-overwrite, billing reserve/settle/release across retries, tenant isolation.
6. **Verification evidence rule:** persistent/cloud capabilities may be labeled **RUNTIME VERIFIED** only with logs/screenshots/artifacts from a real run; otherwise keep **IMPLEMENTED/NOT TESTED/PLANNED**. Do not treat mocked transports as proof of persistence.

**Status:** **PLANNED**.

---

## 18. Migration and Backward Compatibility

- Phase 1–2 are additive and disabled by default behind a setting/feature flag (`persistentExecution.mode = off | window-background | host`); current in-process/worker behavior stays default until acceptance criteria pass.
- SQLite migrations are additive tables/indexes; older app versions ignore new tables; task records carry schema version.
- Existing Pi sessions, goals, task graph, rewind snapshots, checkpoints stay readable; host uses the same paths/SQLite database with WAL and busy timeout, or a separate DB referenced by the host.
- Renderer queue migration: on first host-enabled run, import `message-queue.v1` entries once (idempotent migration marker) and clear/ignore renderer writes thereafter; without host, current queue UI remains.
- Desktop/host version skew: Desktop can still run embedded mode if host is missing or incompatible; show update notice. Old host processes should not keep serving after app updates (version check + safe restart when idle).
- Rollback: disable flag, keep embedded runtime path intact; tasks created in host remain readable/exportable.

**Status:** **PLANNED**.

---

## 19. Risks, Limitations and Trade-offs

- **Scope/complexity:** independent host + cloud is a major subsystem; do not start cloud before local durable execution is proven.
- **Single-process runtime extraction:** `agentHost`/Brain modules have Electron/platform-coupled imports; extraction will expose hidden coupling and must not fork logic.
- **Windows Session 0 limits:** Windows Service as worker would break workspace/desktop/env assumptions — avoid.
- **Logoff/shutdown:** OS may terminate user processes quickly; guarantees are checkpoint + recovery, not zero-loss continuation through power-off.
- **Tool idempotency:** arbitrary shell commands and external APIs cannot always be verified; some tasks must stop in `recovering`/needs-attention rather than self-retry.
- **SQLite contention:** Desktop and Background Host sharing DB need single-writer discipline or separate DB; WAL helps but product semantics must avoid two Brain instances on one session.
- **Security surface:** local background host adds a persistent local endpoint; strict pipe ACL, token auth, explicit API methods and rate/size limits are mandatory.
- **Cost runaway:** unattended execution needs budget caps and kill switch; enterprise Casdoor resource API is optional and may be unavailable, so local cap accounting is required too.
- **Tray expectation:** Electron hidden window still runs renderer unless window is truly closed/hidden carefully; minimize memory by closing renderer UI and keeping runtime host/worker alive, recreating window on open.
- **Docs drift:** `docs/NINIDE.md` cloud execution reference is stale; update docs during Phase 0 without claiming missing functionality.

---

## 20. Phased Implementation Roadmap

### Phase 0 — Audit & portability spike
- Freeze this audit, correct stale docs (`cloudExecution.ts` mismatch), list every Electron-specific import in Brain/agentHost, define `RuntimeHostPort` seams.
- **Acceptance:** written module boundary list; build of host module in plain Node fails only at documented Electron-only modules; no behavior change.

### Phase 1 — Durable task execution and checkpointing
- Add task/event/tool-intent/approval/schedule persistence (reuse `WriterLeaseStore`, `DurableOperationStore`, `WorkflowJournalStore`); recovery coordinator; persist renderer queue to host; budget governor; resume-from-checkpoint in current runtime.
- **Acceptance:** simulated crash at each checkpoint boundary produces no duplicate side effects; pending approvals/schedules/queue survive restart in tests; state machine transitions audited; tests pass.

### Phase 2 — Window-independent local execution
- Hide-on-close with tray, tray recreate window, reconnect event cursor, settings and quit UX changes; keep canonical runtime worker alive without renderer.
- **Acceptance:** automated Electron test closes window during a running task, task completes, reopened window shows live progress and history; explicit Quit still stops/asks.

### Phase 3 — Independent Background Host
- Extract standalone host entry; named-pipe auth + pairing; auto-start at logon; Desktop host client; per-workspace lease; migration.
- **Acceptance:** Desktop exits while task running; host completes it; Desktop restart reconnects with full events; unauthorized pipe clients rejected in security tests; host crash recovery passes.

### Phase 4 — Application exit and Windows restart recovery
- Shutdown checkpointing, logon recovery, lease expiry/fencing, VM tests for logoff/force-kill/reboot.
- **Acceptance:** in Windows VM, task interrupted by host kill/reboot reaches `recovering` then verified continuation or explicit safe failure; no blind replay of side effects; evidence logged.

### Phase 5 — Cloud persistent execution
- Control-plane service, worker image running same canonical host, task queue/leases/events, cloud auth and secret delivery, billing/quotas, workspace provisioning.
- **Acceptance:** staging run: start cloud task, power off desktop, task completes in cloud, Desktop reconnects and shows events; worker kill resumes without duplicate side effects; billing reconciliation test passes.

### Phase 6 — Local/cloud workspace synchronization
- Git branch/worktree sync, conflict detection UI, dirty local state policy, atomic restore, preview/apply.
- **Acceptance:** newer local edit is never silently overwritten; conflicts surface to user; sync/rollback tests pass.

### Phase 7 — Full reliability, security and stress testing
- Long-running soak tests, E2E on packaged installer, security review (pipe, secrets, sandbox, cloud tenancy), failure injection matrix, docs with status labels.
- **Acceptance:** checklist signed with RUNTIME VERIFIED evidence; no open high-severity security finding; documented limits.

---

## 21. Dependencies and Prerequisites

1. Architecture decision approving the single canonical host packaging and host-port extraction (must not fork Brain).
2. Shared SQLite schema migration mechanism for task/event/intent tables in `packages/runtime/storage`.
3. Standalone host runtime packaging choice (Node-served headless entry bundled with app/optional host component) and signed installer/login auto-start.
4. Windows named-pipe transport + DPAPI secret storage implementation and security review; `winSandbox.exe` availability verification in host install path.
5. Decision on settings/defaults for close-to-background and host auto-start; user consent UX.
6. Cloud only: backend/control-plane infrastructure, deployment/observability, object/block storage for checkpoints, container isolation, billing endpoint integration, and staging credentials — **none exist in this repository today**.
7. Tests/fault-injection harness and disposable Windows VM for restart verification.

---

## 22. Acceptance Criteria Summary (per phase)

| Phase | Key acceptance criteria |
|---|---|
| 0 | Audit verified against source; portability seams documented; no runtime behavior changed. |
| 1 | Crash-safe task lifecycle (`queued/running/waiting_approval/waiting_input/paused/recovering/completed/failed/cancelled`); checkpoints + tool intents prevent blind side-effect replay; queue/approval/schedule persistence tested; budget cap enforced. |
| 2 | Closing window keeps task running via tray; reopening reconnects live; explicit quit behavior clear; no renderer dependency for execution. |
| 3 | App exit leaves task running in per-user host; authenticated named pipe; host restart/crash recovery with fencing; Desktop reconnect. |
| 4 | Windows logoff/reboot/force-kill recovery verified in VM with no duplicate side effects and explicit state for uncertain operations. |
| 5 | Same canonical Brain runs in cloud worker; task continues after desktop power-off; worker interruption recovers; leases and billing reconcile; staging RUNTIME VERIFIED evidence. |
| 6 | Cloud/local sync never overwrites newer local edits; conflicts presented; branches/worktrees isolated; atomic restore. |
| 7 | Packaged E2E, security review, stress/soak results and documentation all pass with explicit status labels. |

---

*End of planning deliverable. All future phases remain **PLANNED** until implemented and verified.*
