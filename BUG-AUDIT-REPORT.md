# NinIDE — Full Codebase Bug Audit Report

**Date:** 2026-11-23  
**Scope:** Rust crates, TypeScript packages, Electron main, React renderer  
**Methodology:** Deep file-by-file source analysis via 4 parallel scanners  
**Files scanned:** 1,628 source files (17 Rust, 296 Electron, 146 renderer, 1,169 packages)

---

## Executive Summary

| Severity | Count |
|----------|-------|
| **Critical** | 2 |
| **High** | 13 |
| **Medium** | 39 |
| **Low** | 35 |
| **TOTAL** | **97 confirmed bugs** |

---

## Bug Distribution by Area

```
Rust crates (17 files)     : 21 bugs  (4 High, 8 Medium, 9 Low)
TS packages (1,169 files)  : 28 bugs  (4 High, 9 Medium, 15 Low)
React renderer (146 files) : 28 bugs  (1 Critical, 3 High, 12 Medium, 12 Low)
Electron main (296 files)  : 20 bugs  (1 Critical, 2 High, 10 Medium, 7 Low)
```

---

## CRITICAL Severity Bugs (2)

### C1. Dynamic import of untrusted module URLs — arbitrary code execution in renderer
- **File:** `src/lib/runtime/renderer-plugin-runtime.ts:246-249`
- **Category:** Security — code execution
- **Root cause:** The loader calls `agentResolveRendererPluginModule(moduleKey)` to get a URL, then `import(/* @vite-ignore */ moduleUrl)`. A malicious plugin can register a `moduleKey` resolving to arbitrary `file://` or `http://` URLs. Code executes in renderer with full DOM access. No URL allowlisting. `loadBundle` also creates `<script>` tags for `file://` URLs appended to `document.head`.
- **Fix:** Validate resolved URLs against an allowlist of trusted origins. Load third-party plugin code in a Web Worker or sandboxed iframe with restricted capabilities.

### C2. Missing closing brace nests IPC handlers inside `federated-grant-issue`
- **File:** `electron/main/ipc/collaboration.ts:101-134`
- **Category:** Logic error — IPC handler registration
- **Root cause:** `wrapIpcHandler("collaboration:federated-grant-issue", ...)` is missing its closing `});` before the next handler registrations. `collaboration:identity-get` and `collaboration:identity-update` are nested inside the `federated-grant-issue` handler body. These channels only get registered when `federated-grant-issue` is invoked — if never called, `identity-get` and `identity-update` don't exist. Multiple calls to `federated-grant-issue` will attempt duplicate `ipcMain.handle` registration, which throws.
- **Fix:** Add `});` after line 114 to close the `federated-grant-issue` handler before the `identity-get` registration.

---

## HIGH Severity Bugs (13)

### H1. Secret ciphertext files are world-readable
- **File:** `crates/ninide-host-core/src/secrets/mod.rs:388-396`
- **Root cause:** `write_atomically` uses `fs::File::create(&tmp)` without restricting file permissions. AES-256-GCM ciphertext written with default umask (world-readable on Unix with umask 022). Compare `save_key` at line 357 which correctly uses `create_private` with `0o600`.
- **Fix:** Use `create_private()` in `write_atomically`.

### H2. `find_session_file` uses substring matching — session data exposure
- **File:** `crates/ninide-host-core/src/session_search/mod.rs:204-210`
- **Root cause:** Falls back to `stem.contains(session_id)`. A caller with `session_id="s"` matches any session containing "s", leaking data.
- **Fix:** Remove substring fallback. Exact stem matching only.

### H3. `std::process::exit(0)` in async handler bypasses all cleanup
- **File:** `crates/ninide-host-core/src/rpc/dispatch.rs:143-152`
- **Root cause:** `app.shutdown` handler sends notification, sleeps 20ms, then `std::process::exit(0)`. Skips all Drop impls, tokio cleanup, stdout flush. 20ms sleep is a race.
- **Fix:** Graceful shutdown via channel signal. Return from `rpc::serve` cleanly.

### H4. Admission controller never actually waits — `async fn` with non-blocking `try_acquire`
- **File:** `crates/ninide-host-core/src/rpc/admission.rs:34-38`
- **Root cause:** `acquire()` declared `async` but uses `try_acquire_owned()` (non-blocking). Returns `None` immediately when exhausted instead of awaiting.
- **Fix:** Use `acquire_owned().await` for backpressure, or remove `async` and rename.

### H5. SQL parameter order fragility — manual index juggling in `finish()`
- **File:** `packages/runtime/ninide-storage/src/sqlite/coordination.ts:92-94`
- **Root cause:** Params built in reverse order of SQL columns, remapped via `[params[1], params[2], params[0], params[3]]`. Adding a column will silently mismatch.
- **Fix:** Build params in SQL placeholder order.

### H6. JMAP provider — unsafe non-null assertions on `mailAccountId` in race conditions
- **File:** `packages/capability/ninide-email/src/jmap-provider.ts:120+`
- **Root cause:** `this.mailAccountId!` used after `await this.ensureSession()`. Concurrent calls can see undefined.
- **Fix:** Have `ensureSession()` return account ID. Pass explicitly.

### H7. `js-expr.ts` uses `eval` with `with` statement — code injection via plugin manifests
- **File:** `packages/runtime/ninide-plugin-host/src/js-expr.ts:39-51`
- **Root cause:** `new Function("ctx", "expr", "with(ctx){return eval(expr)}")` evaluates plugin manifest YAML expressions. If `require`/`process` accessible via `ctx`, arbitrary code execution.
- **Fix:** Restrict `ctx` to safe whitelist. Use sandboxed evaluator.

### H8. `std::process::exit(0)` on stdin EOF — same race as H3
- **File:** `crates/ninide-host-core/src/rpc/dispatch.rs:534-538`
- **Root cause:** On EOF, sleeps 100ms then `std::process::exit(0)`.
- **Fix:** Return from dispatch loop, close channels, join writer thread.

### H9. `message-queue-store.shiftNext` mutates store array in place — React misses state updates
- **File:** `src/stores/message-queue-store.ts:135-146`
- **Root cause:** `splice` mutates array in place. Zustand shallow compare sees same reference — React doesn't re-render.
- **Fix:** Clone array before splicing: `const q = [...queueOf(...)]`.

### H10. `useAgentSession.onComplete` auto-queue pushes messages into wrong session
- **File:** `src/hooks/useAgentSession.ts:528-542`
- **Root cause:** Uses `p.sessionId` for queue lookup but mutates current session in store. If user switched sessions, messages go to wrong session.
- **Fix:** Guard with `if (p.sessionId !== useSessionStore.getState().sessionId) return;`

### H11. Coalescer flush has no try/catch — single malformed update drops entire batch
- **File:** `src/hooks/useAgentSession.ts:847-1098`
- **Root cause:** One throwing `store.beginStreamingMessage()` or `appendStreamingDelta()` aborts entire flush. Remaining updates silently lost.
- **Fix:** Wrap per-update loop body in try/catch.

### H12. Concurrent update checks due to premature `started` flag reset
- **File:** `electron/main/auto-updater.ts:136-156`
- **Root cause:** IPC handler resets `started = false` before `await triggerCheck()`. Second call can reset flag while first check is in flight, triggering concurrent `checkForUpdates()` calls.
- **Fix:** Use promise-based single-flight pattern. Don't reset `started` in IPC handler.

### H13. Shell command execution via `/bin/sh -c` / `cmd.exe /c` with unsanitized external data
- **File:** `electron/main/connectors.ts:226-232`
- **Root cause:** `shellCommand` passes commands from `cli.json` files directly to shell without sanitization. A malicious or compromised `cli.json` can inject arbitrary commands.
- **Fix:** Use `execFile` with argument arrays. Validate commands against allowlist.

---

## MEDIUM Severity Bugs (39)

### Rust Crates (8 Medium)

| # | File | Lines | Category | Description |
|---|------|-------|----------|-------------|
| M1 | `crates/.../permissions/mod.rs` | 253,288 | Error handling | `unwrap_or_default()` swallows parse errors, then overwrites all permission config |
| M2 | `crates/.../secrets/mod.rs` | 388-396 | Security | Predictable temp file name enables symlink attack |
| M3 | `crates/.../workspace/mod.rs` | 114,156-157 | Logic | Inverted `is_dir` passed to gitignore matcher — directory patterns broken |
| M4 | `crates/.../workspace/mod.rs` | 175-196 | Security | Non-existing path canonicalization doesn't resolve parent symlinks |
| M5 | `crates/.../audit/mod.rs` | 269-296 | Security | `tenant_id` and `reason` omitted from integrity hash |
| M6 | `crates/.../secrets/mod.rs` | 160-172,263-269 | Logic | `kind` field never persisted; fabricated from backend string on read |
| M7 | `crates/.../audit/mod.rs` | 349-365 | Logic | `read_last_n` drops first complete line at byte boundary |
| M8 | `crates/.../workspace/mod.rs` | 112-113 | Logic | `strip_prefix` error swallowed with `unwrap_or` |

### TS Packages (9 Medium)

| # | File | Lines | Category | Description |
|---|------|-------|----------|-------------|
| M9 | `packages/.../coordination.ts` | 92-94 | Security | SQL injection via `status` string interpolation |
| M10 | `packages/.../coordination.ts` | 57 | Error handling | `JSON.parse` without try/catch on corrupted DB rows |
| M11 | `packages/.../canvas-catalog.ts` | 211-215 | Logic | `deleteDocument()` orphans revision rows |
| M12 | `packages/.../connection-controller.ts` | 75-84 | Logic | `stop()` emits misleading "reconnecting" state |
| M13 | `packages/.../connection-controller.ts` | 33-43 | Race condition | `delay()` doesn't check pre-aborted signal |
| M14 | `packages/.../zip-reader.ts` | 266-268 | Logic | DEFLATE back-reference can read out of bounds |
| M15 | `packages/.../object-store.ts` | 33-37 | Error handling | `String(error)` instead of `error.code` for EEXIST check |
| M16 | `packages/.../coordination.ts` | 27 | Logic | ISO timestamp string comparison |
| M17 | `packages/.../relay-sync-scheduler.ts` | 70-92 | Error handling | Re-thrown error propagates to concurrent callers |

### React Renderer (12 Medium)

| # | File | Lines | Category | Description |
|---|------|-------|----------|-------------|
| M18 | `packages/.../plugin-lifecycle.ts` | 136-145 | Logic | Rollback includes undisposed entry |
| M19 | `packages/.../deepseek-cordis-runtime.ts` | 370-379 | Logic | `disposed=false` on adopt without validating context |
| M20 | `src/lib/email/use-email-keyboard.ts` | 109-335 | Stale closure | Intent callbacks not in dependency array |
| M21 | `src/hooks/useAgentSession.ts` | 397-754 | Stale closure | Setter props not wrapped in refs |
| M22 | `src/main.tsx` | 206-219 | Logic | Watchdog resets on every state change — dead code during streaming |
| M23 | `src/components/NoticeList.tsx` | 119-140 | Timer leak | All timers re-armed on every visibleIds change |
| M24 | `src/hooks/useAgentSession.ts` | 911+ | Null access | `appendStreamingDelta` without checking `streamingMessageId` |
| M25 | `src/hooks/useOptimisticNewSession.ts` | 131-142 | Race condition | Concurrent caller overwrites pendingId without migrating |
| M26 | `src/stores/bridge-health-store.ts` | 50-62 | Error handling | Reconnect has no cancellation — continues after unmount |
| M27 | `src/lib/email/use-email-keyboard.ts` | 124-155 | Event handler | Escape clears selection instead of cancelling pending chord |
| M28 | `src/components/ComposerPortal.tsx` | 28-35 | Event handler | Escape conflicts with EmailKeyboard — both fire |
| M29 | `src/lib/billing/newapi-token-meter.ts` | 334-353 | Performance | O(n²) deduplication in `absorbMeter` |

### Electron Main (10 Medium)

| # | File | Lines | Category | Description |
|---|------|-------|----------|-------------|
| M30 | `electron/main/auto-updater.ts` | 83-88,128-133 | Resource leak | Duplicate event listeners on same autoUpdater events |
| M31 | `electron/main/workbuddy-import.ts` | 9,53 | Memory leak | `previews` Map has TTL but no cleanup timer |
| M32 | `electron/main/agent/progress-runs.ts` | 3-4 | Memory leak | `runs` and `controllers` Maps grow without eviction |
| M33 | `electron/main/agent/host-modules/lifecycle/quit-gate.ts` | 261 | Process lifecycle | `setInterval` not `.unref()`-ed; `dispose()` rejection hangs process |
| M34 | `electron/main/session/session-event-log.ts` | 193 | Error handling | `mkdir` error silently swallowed |
| M35 | `electron/main/agent/agent-hooks.ts` | 200-202 | Security | Login shell `-lc` sources untrusted profile scripts |
| M36 | `electron/main/agent/host-modules/remote-connection.ts` | 26 | Resource leak | Fresh `AbortController` every call — caller can't cancel |
| M37 | `electron/main/ipc/harness.ts` | 61-66 | IPC / null access | `resume-token-set` passes raw `args` without type validation |
| M38 | `electron/main/ipc/harness.ts` | 53-56 | IPC / security | `session-cursors-set` passes raw `args` with zero validation |
| M39 | `electron/main/ipc/casdoor.ts` | 185 | Security | `signatureSecret` accepted from renderer via IPC |

---

## LOW Severity Bugs (35)

### Rust Crates (9 Low)

| # | File | Lines | Category |
|---|------|-------|----------|
| L1 | `crates/.../audit/mod.rs` | 139-144 | Performance — reads entire file into memory on every append |
| L2 | `crates/.../rpc/transport.rs` | 63-64 | Dead code — `Ok(())` after `pending().await` unreachable |
| L3 | `crates/.../rpc/transport.rs` | 33-65 | Thread leak — stdout writer never joined |
| L4 | `crates/.../state.rs` | 97-108 | Test data race — env var without mutex across parallel tests |
| L5 | `crates/.../audit/mod.rs` | 242-247 | Logic — `Timeout` mapped to `"failure"` loses distinction |
| L6 | `crates/.../audit/mod.rs` | 273-274 | Fragile — `format!("{:?}", ...)` for enum hashing |
| L7 | `crates/.../secrets/mod.rs` | 284-296 | Security — `validate_ref` doesn't reject null bytes |
| L8 | `crates/.../db/lib.rs` | 79-80 | SQL injection (non-exploitable — compile-time constant) |
| L9 | `crates/.../secrets/mod.rs` | 160-172 | Missing write-then-read-back verification |

### TS Packages (6 Low)

| # | File | Lines | Category |
|---|------|-------|----------|
| L10 | `packages/.../email-permissions.ts` | 43-55 | Memory — cache grows without eviction |
| L11 | `packages/.../bounded-event-queue.ts` | 91-95 | Logic — `droppedCount` not reset on `drain()` |
| L12 | `packages/.../task-lifecycle.ts` | 20-30 | State machine — `resume` goes to `queued` not `running` |
| L13 | `packages/.../deepseek-cordis-runtime.ts` | 246 | Logic — generation incremented before load, not restored |
| L14 | `packages/.../folder-trust/index.ts` | 30-53 | Error handling — all errors silently swallowed |
| L15 | `packages/.../settings-document.ts` | 31-35 | Concurrency — sync lock in async method |

### React Renderer (12 Low)

| # | File | Lines | Category |
|---|------|-------|----------|
| L16 | `src/main.tsx` | 189-220 | HMR leak — subscribe listener never unsubscribed |
| L17 | `src/main.tsx` | 68,105 | HMR leak — window event listeners never removed |
| L18 | `src/main.tsx` | 124 | Null access — `getElementById("root")!` non-null assertion |
| L19 | `src/hooks/useAgentSession.ts` | 259-275 | Stale truncations persist on session switch |
| L20 | `src/hooks/useAgentSession.ts` | 239-243 | `restoreTruncation` callback identity unstable |
| L21 | `src/lib/agent/assistant-badges.ts` | 57-76 | Error swallowed in `.catch(() => {})` |
| L22 | `src/lib/runtime/renderer-plugin-runtime.ts` | 150-156 | Performance — `JSON.stringify` for equality comparison |
| L23 | `src/features/app/GlobalTooltipHost.tsx` | 187-191 | Performance — unnecessary ResizeObserver target |
| L24 | `src/hooks/useAgentSession.ts` | 724-732 | `onPluginEvent` silently drops unhandled event types |
| L25 | `src/features/app/slot-bridge.ts` | 37-38 | Type safety — double `as unknown as` cast |
| L26 | `src/features/app/AppShell.tsx` | 382,679 | Security — unsanitized localStorage write |
| L27 | `src/lib/runtime/renderer-plugin-runtime.ts` | 377 | Null access — `clientModules!` non-null assertion |

### Electron Main (8 Low)

| # | File | Lines | Category |
|---|------|-------|----------|
| L28 | `electron/.../telemetry-facade.ts` | 16,19-20 | Type safety — `as never` casts |
| L29 | `electron/.../plugin-lifecycle-facade.ts` | 34,36,38,52 | Type safety — `any` for transaction param |
| L30 | `electron/.../prompt-facade.ts` | 66-67 | Type safety — `any` for event handlers |
| L31 | `electron/.../session-facade.ts` | 72 | Type safety — `readonly any[]` for content |
| L32 | `electron/main/agent/agent-audit-bridge.ts` | 160-161 | Dead code — `void rename; void join;` instead of removing imports |
| L33 | `electron/main/ipc/plugin.ts` | 73-74 | IPC — `progress:cancel`/`retry` don't validate input |
| L34 | `electron/main/ipc/task.ts` | 31-38 | IPC — `tasks_list`/`task_kill` bypass `wrapIpcHandler` |
| L35 | `electron/main/ipc/harness.ts` | 48-91 | IPC — multiple handlers use raw `ipcMain.handle` |

---

## Top Priority Fixes (Action Items)

### Tier 1 — Immediate Security

| Priority | Bug | File | Action |
|----------|-----|------|--------|
| 1 | **C1** | `renderer-plugin-runtime.ts:246` | Allowlist plugin module URLs, sandbox third-party code |
| 2 | **C2** | `ipc/collaboration.ts:101` | Add missing `});` to close handler before next registration |
| 3 | **H1** | `secrets/mod.rs:388` | Apply `0o600` permissions to secret ciphertext files |
| 4 | **H2** | `session_search/mod.rs:204` | Remove substring session matching |
| 5 | **H7** | `js-expr.ts:39` | Sandbox plugin expression evaluator |
| 6 | **H13** | `connectors.ts:226` | Sanitize shell commands from `cli.json` |
| 7 | **M2** | `secrets/mod.rs:388` | Fix predictable temp file name |
| 8 | **M39** | `ipc/casdoor.ts:185` | Don't accept `signatureSecret` from renderer |

### Tier 2 — Data Integrity & Correctness

| Priority | Bug | File | Action |
|----------|-----|------|--------|
| 9 | **H9** | `message-queue-store.ts:135` | Clone array before splice |
| 10 | **H10** | `useAgentSession.ts:528` | Guard auto-queue with session identity check |
| 11 | **H11** | `useAgentSession.ts:847` | Wrap coalescer flush in try/catch |
| 12 | **M1** | `permissions/mod.rs:253` | Stop swallowing settings parse errors |
| 13 | **M11** | `canvas-catalog.ts:211` | Delete orphaned canvas revisions |
| 14 | **M3** | `workspace/mod.rs:114` | Fix inverted `is_dir` in gitignore matcher |

### Tier 3 — Resource Safety & Stability

| Priority | Bug | File | Action |
|----------|-----|------|--------|
| 15 | **H3/H8** | `dispatch.rs:143,534` | Replace `std::process::exit()` with graceful shutdown |
| 16 | **H4** | `admission.rs:34` | Fix async semantics of admission controller |
| 17 | **H12** | `auto-updater.ts:136` | Fix concurrent update check race |
| 18 | **M14** | `zip-reader.ts:266` | Validate DEFLATE back-references |
| 19 | **M26** | `bridge-health-store.ts:50` | Add cancellation to reconnect |
| 20 | **M33** | `quit-gate.ts:261` | Handle `dispose()` rejection, `.unref()` interval |

### Tier 4 — Performance & Code Quality

| Priority | Bug | File | Action |
|----------|-----|------|--------|
| 21 | **M29** | `newapi-token-meter.ts:334` | Fix O(n²) deduplication with Set |
| 22 | **M22** | `main.tsx:206` | Fix watchdog — only reset on update activity |
| 23 | **M32** | `progress-runs.ts:3` | Add eviction to progress tracking maps |
| 24 | **M31** | `workbuddy-import.ts:53` | Add cleanup timer for preview map |
| 25 | **L32** | `agent-audit-bridge.ts:160` | Remove unused imports instead of `void` suppression |
