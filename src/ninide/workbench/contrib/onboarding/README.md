# @ninide/ui-onboarding

First-run onboarding UI layer covering the initial flows from first launch to first task.

| Capability                  | Component                     | Slot                   |
| --------------------------- | ----------------------------- | ---------------------- |
| Resumable step wizard       | `OnboardingWizard`            | `onboarding.wizard`    |
| Anchored spotlight tour     | `TourModal` + `TourSpotlight` | `onboarding.tour`      |
| Data directory prompt       | `DataDirPrompt`               | `onboarding.data-dir`  |
| Lightweight feedback popup  | `FeedbackPopup`               | `onboarding.feedback`  |
| Release summary card        | `WhatsNewCard`                | `onboarding.whats-new` |

Works alongside `@ninide/ui-shell`'s `OnboardingChecklist` and `StartupSplash`: those stay available as persistent home surfaces, while this package renders one-time onboarding flows.

## Design Constraints

- **Minimal Dependencies**: Built on `react`, `react-dom` (portals), `@ninide/nls`, and `--wb-*` tokens without external UI widget libraries.
- **Data-Driven**: Wizard steps use `{ id, title, render }[]`, and tour steps use `{ id, title, target, placement }[]` without importing feature business modules.
- **Host-Owned Side Effects**: `onSubmit`, `onDismiss`, and `onComplete` delegate back to the host for IPC, disk writes, or telemetry.
- **Injectable Storage**: Accepts `storage?: { getItem, setItem, removeItem }` defaulting to `window.localStorage` (pass `null` for in-memory mode in tests or private sessions).

## Wizard State Machine

`lib/onboarding-reducer.ts` exposes pure functions mapping `storage -> state -> state` so UI and persistence remain independently testable:

```ts
import {
  readOnboardingState,
  nextOnboardingStep,
  writeOnboardingState,
} from "@ninide/ui-onboarding/lib/onboarding-reducer";

let state = readOnboardingState(window.localStorage, ["welcome", "provider", "done"]);
state = nextOnboardingStep(state, ["welcome", "provider", "done"]);
writeOnboardingState(window.localStorage, state);
```

Semantics:

- `active` always tracks the current cursor step; navigating backward returns the previous active step to `pending`, while `done` and `skipped` are preserved.
- Step additions/removals reconcile by `id`: matching steps keep their progress and new steps append as `pending`.
- Malformed or version-mismatched storage payloads safely fall back to a fresh state without throwing.

## Tour

```tsx
import { TourModal, useTourController } from "@ninide/ui-onboarding";

const tour = useTourController({ autoOpen: true });
return (
  <>
    <button onClick={() => tour.start()}>Replay tour</button>
    <TourModal open={tour.open} steps={tour.steps} onFinish={tour.stop} onClose={tour.stop} />
  </>
);
```

Target anchors use `data-tour="<id>"` (or any CSS selector). Degrade behavior:

1. Missing target automatically advances to the next reachable step.
2. No reachable steps remaining calls `onFinish`.
3. Missing viewport metrics (jsdom / SSR) fall back to fixed positioning bounds.

`computeCardPosition()`, `probeTourStep()`, and `findAvailableTourIndex()` are pure functions testable without layout engines.

## Usage

```tsx
import {
  OnboardingWizard,
  DataDirPrompt,
  FeedbackPopup,
  WhatsNewCard,
} from "@ninide/ui-onboarding";

<OnboardingWizard
  steps={[
    { id: "welcome", title: "Welcome" },
    { id: "theme", title: "Choose Theme", optional: true },
    { id: "provider", title: "Connect Model", render: (api) => <ProviderForm onDone={api.next} /> },
  ]}
  onComplete={closeWizard}
  onSkip={closeWizard}
  onDismiss={closeWizard}
/>;
```

`apply(ctx)` registers all five surfaces in their corresponding slots: defaults for wizard and tour render zero-config, while callback-driven surfaces (`data-dir`, `feedback`, `whats-new`) render `null` when required host handlers are absent.
