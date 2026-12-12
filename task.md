# Startup Setup and Theme

## Goal

Make startup visuals respect the saved Ninsor appearance and open the setup
page on every app launch, with a path to the existing Home page.

## User Flow

1. **Startup splash**
   - Keep the existing centered logo and loading animation.
   - Apply the saved light or dark theme before displaying the splash to avoid
     a dark-theme flash when light mode is selected.
   - Use dark mode as the default when no appearance preference has been saved.
2. **Welcome and account options**
   - After the splash, show a centered welcome page with
     Sign In, Sign Up, and Continue as Guest actions.
   - This phase has no authentication server. Do not claim that sign-in or
     sign-up succeeded, store credentials, or simulate an authenticated user.
   - Keep Continue as Guest available so the user can proceed without an
     account.
3. **Initial setup**
   - Show language and appearance controls alongside the relevant existing
     agent settings. Use a two-column layout when space allows and stack the
     sections on narrow windows.
   - Reuse the existing language, theme, agent-settings, and SDK services and
     state. Do not create duplicate settings or a second application shell.
   - Show the official Agent SDK's real runtime status. Do not invent a
     separate activation control when the runtime owns initialization.
   - Provide a conversation-history import area for existing AI conversations.
     Users should be able to provide conversation content, review it, and
     import it into Ninsor so they can continue working from that context.
     Support for source-specific formats must be explicit. The request names
     “Cloud Code”; confirm whether this means Claude Code before implementing
     a source-specific importer.
4. **Finish setup**
   - Save the selected language, appearance, and supported agent settings.
   - Continue to the existing Home page, preserving its four cards and
     project-add workflow.
   - Completing setup opens the existing Home page for the current run.
     The next app launch opens setup again.

## Acceptance Criteria

- The splash, welcome, setup, and Home screens all use the saved theme from
  their first visible frame. Dark mode remains the default for new installs.
- Sign In uses the existing enterprise sign-in flow, and Continue as Guest
  advances to setup. Do not show an unsupported Sign Up action.
- Language and appearance choices persist and are applied on the next launch.
- Setup reuses existing agent settings and the official SDK integration; it
  does not add a parallel provider or settings system.
- Imported conversation content is previewed before import and is available
  in Ninsor for continued work. Unsupported formats are identified clearly.
- Completing setup opens the existing Home page for the current run; the next
  app launch opens setup again without replacing Home's navigation or project
  actions.
- All controls work with keyboard navigation and visible focus, and the layout
  remains usable in narrow windows.

## Implementation Constraints

- Keep this as a React/TypeScript workbench flow using existing routes,
  components, services, and theme tokens.
- Use the shared UI primitives for controls, including the shared Select for
  language selection. Do not add raw native select elements or parallel
  dropdown, dialog, theme, or page-shell systems.
- Use the existing localization system for user-facing text.
- Do not add authentication or external-provider backends in this task.
- Do not add mock success states, fake SDK activation, or fabricated imported
  conversations.

## Out of Scope

- Authentication, account creation, and server-side session management.
- Automatic synchronization with external AI providers.
- Replacing or redesigning the existing Home page, project flow, or agent
  settings page.
- Adding a new model provider or replacing the official Agent SDK.

## Implementation Status

- **IMPLEMENTED:** Welcome and setup screens shown on every launch; setup
  completion navigates to Home for the current run without persisting a
  completion gate. The setup page uses the existing theme tokens and a wider
  responsive content area.
  dark default theme with saved light/dark preference applied synchronously,
  existing language/theme/agent settings controls, and a live agent-runtime
  initialization status. Sign-in and sign-up explicitly report that account
  services are unavailable; they do not submit credentials.
- **IMPLEMENTED:** Pasted transcript preview and start-from-context flow. It
  creates a real Ninsor session with the transcript as one untrusted context
  message; it does not reconstruct individual provider turns or parse provider
  export files.
- **IMPLEMENTED:** Existing Home page and its project actions remain in place
  after setup.
- **PLANNED:** Provider-specific conversation import remains out of scope until
  the requested “Cloud Code” source is clarified. SDK activation is managed by
  the app runtime; no independent activation toggle is available.
- **TESTED:** Focused onboarding tests (4 passed), TypeScript checks,
  UI-boundary validation, and renderer production build.
- **RUNTIME VERIFIED:** Not verified. The current running app's accessibility
  surface did not expose the renderer UI and its screenshot was unavailable.
