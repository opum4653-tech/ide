# NINSOR — UNIVERSAL COMPUTER USE SUBAGENT
## Architecture Research, Integration & Production Implementation Plan

### ROLE

Act as a Principal AI Agent Architect, Senior Electron/TypeScript Engineer, Computer-Use Systems Engineer, and Autonomous Agent Infrastructure Specialist.

Your assignment is to extend Ninsor's existing master development plan with a complete, technically grounded implementation plan for a Universal Computer Use Subagent.

This is an extension of Ninsor's existing architecture, NOT a new independent AI-agent product.

The final system must allow Ninsor's existing Brain to delegate real desktop and browser interaction tasks to a specialized execution subsystem, which can see, understand, interact with, and verify actions on the user's computer.

Do not begin implementation immediately. First inspect the actual repository, existing architecture, current master plan, dependencies, and implementation status. Produce a detailed implementation plan integrated into the existing plan.

---

# 1. NON-NEGOTIABLE ARCHITECTURAL RULES

Preserve all existing Ninsor architectural decisions.

1. There must be exactly ONE canonical Brain: `BrainAgentController`.
2. Never introduce a second Brain, independent reasoning core, or competing orchestration system.
3. Computer Use must be a delegated specialist Subagent operating under the existing Brain.
4. Reuse existing:
   - `packages/agent/`
   - `AgentSlotRegistry`
   - `PortableAgentEngine`
   - `BrainAgentController`
   - `TaskLedger`
   - Existing Core Tools and Model Transport
   - Existing Provider Lifecycle and Capability Detection
   - Existing SQLite canonical persistent storage
5. Do not create duplicate Tool Registries, Memory Systems, Task Ledgers, Provider Managers, or permission systems.
6. Preserve Zero-Agent Independence.
7. Preserve existing Electron + React + TypeScript architecture.
8. Do not migrate the project to another programming language or replace its existing runtime without proven necessity.
9. Do not break existing Coding, Plan, Debug, Ask, Browser, Terminal, or other agent workflows.
10. Reuse existing implementations whenever technically appropriate.

First establish what already exists. Do not assume that a component is missing merely because it is not immediately visible.

# 2. TARGET ARCHITECTURE

Design the following logical structure using existing Ninsor infrastructure:

Ninsor Main Software
    |
    v
Existing Unified Agent Runtime
    |
    v
Single BrainAgentController
    |
    +-- Existing Planning & Reasoning
    +-- Existing Memory & Context
    +-- Existing TaskLedger
    +-- Existing Delegation System
    +-- Existing Tool Registry
    |
    v
Computer Use Subagent
    |
    +-- Computer Use Session Manager
    +-- Screen Observation Engine
    +-- Vision & UI Understanding
    +-- OCR Engine
    +-- Native UI Automation
    +-- Mouse Control
    +-- Keyboard Control
    +-- Window & Application Manager
    +-- Browser Interaction Adapter
    +-- Visual Cursor & Overlay
    +-- Action Verification
    +-- Safety & Permission Enforcement
    +-- Recovery & Interruption Handling
    |
    v
Host-controlled Computer Use Execution Engine
    |
    v
User's Local Computer

Important architectural distinction:

The Computer Use Subagent handles delegated execution. The Computer Use Engine provides reusable low-level capabilities.

The Brain owns reasoning, task planning, delegation, and overall decisions.

The Computer Use Subagent must not become an independent Brain or create its own competing task orchestration system.

# 3. COMPUTER USE CAPABILITIES

Plan a comprehensive computer-use capability.

## A. Visual Screen Observation

The system must be capable of:

- Capturing the user's actual desktop.
- Understanding the current screen.
- Identifying visible applications and windows.
- Detecting buttons, menus, text fields, dialogs, icons, and controls.
- Reading visible text.
- Understanding application state.
- Tracking screen changes after actions.
- Detecting modal dialogs and unexpected popups.
- Identifying when an application is loading or unresponsive.

Support multiple monitors, display scaling, different resolutions, and coordinate transformations.

Implement screenshot redaction and privacy-aware observation.

## B. Mouse Interaction

Support:

- Move cursor.
- Single click.
- Double click.
- Right click.
- Drag and drop.
- Scroll.
- Mouse button operations.
- Coordinate-based interaction.
- UI-element-based interaction.

## C. Keyboard Interaction

Support:

- Text entry.
- Keyboard shortcuts.
- Key combinations.
- Navigation keys.
- Select all, copy, paste, undo, redo.
- Keyboard-driven application navigation.
- Unicode and multilingual text input.

## D. Native Windows Automation

Windows is the first-class implementation target.

Research and evaluate:

- Windows UI Automation (UIA).
- Accessibility APIs.
- Native application controls.
- Window enumeration and activation.
- Focus management.
- Control identification.
- UIA element actions.

Use semantic UI Automation when reliable, and visual coordinate interaction when necessary.

The agent should be able to work with:

- Windows Settings.
- File Explorer.
- Notepad.
- Terminal and PowerShell.
- Installed desktop applications.
- IDEs.
- Office applications.
- System dialogs.
- Other accessible Windows applications.

Never assume that every application exposes accessible controls. Plan a visual fallback.

## E. Browser Automation

Integrate with existing Ninsor browser tools.

Evaluate Playwright, browser-native accessibility trees, DOM inspection, and visual interaction.

Use the most reliable interaction mechanism for each task.

Do not create a duplicate browser automation subsystem if an existing one already provides the required capabilities.

## F. Visible Agent Cursor

Implement a dedicated visual cursor overlay.

Expected functionality:

- Clearly visible agent-controlled pointer.
- Animated movement between controls.
- Click indicators.
- Optional visual highlighting of the active target.
- Action status and execution feedback.
- User/Agent cursor ownership awareness.
- Immediate visual indication when the user takes control.

The visual pointer must reflect actual execution, not merely simulate activity.

The overlay must not obstruct clicks or interfere with screen capture.

# 4. MODEL INDEPENDENCE

Computer Use must integrate with Ninsor's existing Model Provider Infrastructure.

Research and support compatible providers such as:

- OpenAI
- Anthropic
- Google Gemini
- OpenRouter
- xAI
- DeepSeek
- Groq
- Together AI
- Fireworks
- Local models through Ollama
- LM Studio
- Other OpenAI-compatible endpoints

Do not create a separate provider manager.

Use existing provider configuration, API-key storage, model selection, and transport.

### Model Capability Detection

Before execution, identify whether the selected model supports:

- Image input / vision.
- Tool calling or structured action output.
- Multi-turn interaction.
- Required context size.
- Appropriate response formats.

Do not assume every text-only model can directly understand screenshots.

Plan capability-based execution strategies:

1. Vision-capable model: screenshot-based reasoning and action.
2. UIA/OCR-supported workflow: structured accessibility information and text observations.
3. Browser DOM/accessibility workflow: semantic browser interaction.
4. Hybrid workflow: combine vision, OCR, accessibility trees, and browser information.

If the selected model cannot perform the requested computer-use task reliably, report the limitation and recommend a compatible model through the existing provider system.

Never silently substitute another provider or incur additional API costs without authorization.

# 5. INTELLIGENT EXECUTION LOOP

Design a reliable Observe → Understand → Plan → Act → Verify → Continue loop.

Expected execution:

1. Brain receives the user's request.
2. Brain evaluates whether Computer Use is necessary.
3. Brain delegates a task to the Computer Use Subagent.
4. Subagent inspects the current computer state.
5. It sends relevant observations to the selected model through existing Model Transport.
6. Model produces structured actions.
7. Host-controlled execution layer validates the actions.
8. Permission policy evaluates the requested actions.
9. Approved actions are executed.
10. The system observes the resulting screen.
11. It verifies whether the expected result occurred.
12. If necessary, it replans or recovers.
13. It returns structured execution results to Brain.
14. Brain determines the next step or reports completion.

The system must not blindly execute a long list of predicted coordinates without checking intermediate results.

Implement bounded retries, timeouts, action limits, cancellation, and recovery.

# 6. SUBAGENT INTELLIGENCE & DELEGATION

Integrate Computer Use with Ninsor's existing Subagent architecture.

The Brain must be able to:

- Recognize computer-use tasks.
- Decide when to delegate.
- Provide task goals and relevant context.
- Supply execution constraints.
- Track delegated task status.
- Receive observations and progress events.
- Request clarification when necessary.
- Interrupt or cancel execution.
- Resume eligible interrupted tasks.
- Evaluate the final result.

The Computer Use Subagent must return structured information:

- Task ID.
- Execution session ID.
- Current status.
- Actions performed.
- Observations.
- Verification results.
- Errors.
- Pending approvals.
- Recovery information.
- Final outcome.

Support streaming progress through the existing event infrastructure.

Do not introduce an independent agent communication protocol if the current runtime already provides a suitable one.

# 7. COMPUTER USE SAFETY

Security is a core architectural requirement.

Design a host-controlled permission and execution policy.

Implement:

- Immediate Stop control.
- Emergency keyboard shortcut.
- User mouse priority.
- User interruption detection.
- Execution timeouts.
- Application and window restrictions.
- Sensitive information protection.
- Screenshot privacy controls.
- Credential and password-field protection.
- Destructive-action confirmation.
- External submission confirmation.
- Purchase and payment confirmation.
- File deletion confirmation.
- Administrative privilege protection.
- Permission audit events.

Treat visible screen content, web pages, and documents as untrusted data.

Protect against prompt injection through webpages, dialogs, and on-screen instructions.

Never allow an observed screen or model-generated action to override Ninsor's host security policies.

The user must always retain control of the computer.

# 8. SESSION MANAGEMENT & PERSISTENCE

Computer Use must work with Ninsor's existing persistent task architecture.

Plan:

- Persistent execution session metadata.
- TaskLedger integration.
- Session checkpoints.
- Current task state.
- Last verified action.
- Pending approval state.
- Interruption recovery.
- Application/window context.
- Restart and resume handling.

After Ninsor closes or restarts, eligible tasks should be recoverable.

Do not assume that a desktop session can safely continue without re-observing the actual computer state.

Never automatically repeat a non-idempotent action whose outcome is uncertain.

# 9. CROSS-PLATFORM STRATEGY

Use Windows as the initial fully implemented and validated target.

Design platform adapters so macOS and Linux can be added without changing the canonical Brain or the Subagent contract.

Evaluate:

- Windows: UI Automation and native accessibility.
- macOS: Accessibility API and required permissions.
- Linux: AT-SPI and platform-specific input/capture mechanisms.

Do not claim cross-platform support until each platform has passed real tests.

# 10. OPEN-SOURCE RESEARCH REFERENCES

Perform a technical audit of the following projects before finalizing the implementation plan.

A. OpenSky — Primary visual and architectural reference
https://github.com/Abhishek764/opensky

Architecture:
https://github.com/Abhishek764/opensky/blob/main/docs/ARCHITECTURE.md

Study:

- See → Think → Act execution loop.
- OpenAI-compatible model transport.
- Screen observation.
- Native UI Automation.
- Visual cursor overlay.
- Mouse and keyboard execution.
- User interruption handling.
- Safety checks.
- Modular architecture.

B. CUA / TryCua — Native Computer Use infrastructure
https://github.com/trycua/cua

Study:

- CUA Driver.
- Native desktop automation.
- Browser automation.
- MCP integration.
- Typed SDK.
- Cross-platform drivers.
- Action verification.
- Background execution capabilities and platform limitations.

C. Open Interpreter — Model-independent agent architecture
https://github.com/openinterpreter/openinterpreter

Study:

- Existing agent runtime.
- Model/provider abstraction.
- Computer Use QA skill.
- Native application testing.
- Browser automation using agent-browser.
- Native application automation using TryCua.
- Execution permissions and sandboxing.

D. UI-TARS Desktop / Agent TARS
https://github.com/bytedance/UI-TARS-desktop

Study its historical architecture and multimodal GUI-agent design.

IMPORTANT: This repository was archived on November 9, 2026. Treat it as research material, not an automatically recommended production dependency.

Research additional relevant projects where useful.

For every reference:

- Inspect actual source code and license.
- Identify reusable engineering patterns.
- Identify dependencies and limitations.
- Evaluate maintenance and compatibility.
- Distinguish architectural inspiration from direct code reuse.
- Never blindly copy an entire agent runtime.

Produce a source comparison and an adoption matrix.

# 11. INTERNAL MODULE DESIGN

Propose a detailed module structure consistent with the actual repository.

Potential logical responsibilities include:

- ComputerUseSubagent
- ComputerUseCapabilityProvider
- ComputerUseSessionManager
- ComputerUseExecutionAdapter
- ScreenObservationService
- VisionContextAdapter
- OCRAdapter
- NativeUIAutomationAdapter
- MouseInputAdapter
- KeyboardInputAdapter
- WindowManagementAdapter
- BrowserInteractionAdapter
- CursorOverlayController
- ActionVerificationService
- ComputerUseSafetyPolicy
- ComputerUseRecoveryService

These are responsibility names, not mandatory file names.

Before creating any module, verify whether an equivalent implementation already exists.

Prefer extending existing infrastructure over creating redundant modules.

# 12. TESTING & ACCEPTANCE CRITERIA

Design measurable tests.

Minimum scenarios:

1. Open Windows Settings.
2. Navigate to Wi-Fi settings.
3. Open File Explorer.
4. Create a folder.
5. Rename a file.
6. Open Notepad and enter text.
7. Launch an installed desktop application.
8. Navigate a browser.
9. Fill a web form without submitting it.
10. Identify and interact with a dialog.
11. Recover from an unexpected popup.
12. Detect a failed click and retry safely.
13. Stop an active task immediately.
14. Detect when the user takes control of the mouse.
15. Request approval before destructive operations.
16. Resume an eligible interrupted task after application restart.
17. Verify the actual final application state.
18. Test multiple monitor and display scaling scenarios.

Testing must include:

- Unit tests.
- Integration tests.
- Provider compatibility tests.
- Native desktop tests.
- Permission and security tests.
- Interruption tests.
- Recovery tests.
- Regression tests.

Do not mark a feature complete based only on mocks or simulated screenshots.

# 13. PERFORMANCE & RESOURCE MANAGEMENT

Plan:

- Efficient screenshot capture.
- Image resizing and compression.
- Context and screenshot history management.
- Incremental observations.
- Avoiding unnecessary model calls.
- Action latency measurements.
- CPU and RAM monitoring.
- Controlled execution concurrency.
- Cancellation and cleanup.
- Cost and token usage tracking through existing infrastructure.

Do not continuously send full-resolution screenshots if a smaller or more targeted observation is sufficient.

# 14. REQUIRED IMPLEMENTATION PHASES

Organize the work into clear, dependency-aware phases.

Phase 0 — Existing Architecture Audit
Inspect current implementation, existing plan, dependencies, missing functionality, and integration points.

Phase 1 — Architecture & Contracts
Define Subagent contract, execution interfaces, session model, event flow, and host permission boundaries.

Phase 2 — Windows Computer Use Foundation
Screen capture, UI Automation, mouse, keyboard, and application/window control.

Phase 3 — Vision & Model Integration
Model capability detection, structured actions, visual observations, OCR, and provider integration.

Phase 4 — Intelligent Execution Loop
Observe, plan, act, verify, recover, and return results to Brain.

Phase 5 — Visual Interaction Experience
Agent cursor, overlay, progress, user interruption, and Stop controls.

Phase 6 — Persistent Sessions
TaskLedger, checkpointing, restart recovery, and safe resumption.

Phase 7 — Security & Reliability
Permission policies, prompt-injection defense, isolation, and failure handling.

Phase 8 — Integration & Validation
Full integration with Ninsor, existing Subagents, tools, provider lifecycle, and regression tests.

Phase 9 — Cross-Platform Expansion
macOS and Linux adapters after Windows acceptance criteria pass.

Each phase must include dependencies, actual files to modify, expected deliverables, tests, risks, and measurable exit criteria.

# 15. REQUIRED PLAN DOCUMENTATION

Integrate this feature into Ninsor's existing master plan.

Do not create a competing master plan or overwrite unrelated existing decisions.

The plan must include:

1. Current architecture audit.
2. Existing versus missing capabilities.
3. Proposed target architecture.
4. Component responsibility matrix.
5. Subagent delegation flow.
6. Computer Use execution flow.
7. Model capability compatibility matrix.
8. Open-source research and adoption matrix.
9. Proposed repository changes.
10. Security and permission model.
11. Persistent session design.
12. Phase-by-phase implementation roadmap.
13. Test and acceptance matrix.
14. Performance requirements.
15. Dependencies and licensing review.
16. Known limitations and unresolved decisions.

Include Mermaid diagrams where useful.

Clearly label:
- Already implemented.
- Partially implemented.
- Missing.
- Requires verification.
- Proposed new implementation.

Never report a proposed feature as already implemented.

# 16. EXECUTION RULES FOR THIS PLANNING SESSION

For this assignment:

- Inspect before proposing.
- Research before selecting dependencies.
- Verify before assuming.
- Reuse before rebuilding.
- Preserve existing architecture.
- Do not introduce unnecessary custom frameworks.
- Do not duplicate existing tools or services.
- Do not modify unrelated modules.
- Do not start implementation during this planning assignment.
- Do not claim successful integration before actual verification.

If an existing architecture decision conflicts with the proposed design, identify the conflict and explain the smallest safe resolution.

If existing stability or regression gates remain incomplete, explicitly document them as prerequisites and dependencies rather than bypassing them.

# FINAL DELIVERABLE

Produce a complete, repository-grounded Computer Use Subagent implementation plan within Ninsor's existing master development plan.

The result must be detailed enough that a coding agent can execute each phase without inventing missing architecture or creating another Brain.

The ultimate objective:

Ninsor's existing Brain should be able to delegate a real-world task to its Computer Use Subagent, which can observe the user's desktop, understand the environment, control applications through visual and native interfaces, verify actions, recover from errors, and report accurate results.

One Brain. One unified architecture. Multiple specialized capabilities. Real computer interaction.