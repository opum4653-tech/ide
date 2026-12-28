# @ninide/ui-primitives

> Primitive UI layer. Provides foundational, domain-agnostic components including buttons, pills, toasts, modals, spinners, and skeletons.

## Role & Boundaries

This package is a standalone UI package under `src/ninide/workbench/contrib/primitives/`, following `src/ninide/workbench/ui/AGENTS.md`:

- **Package Name**: `@ninide/ui-primitives`, directory `src/ninide/workbench/contrib/primitives/`
- **Registration Surface**: Only registers slots inside `apply()` exported from `./client` when `SlotProvider` mounts
- **Public API**: Runtime exports are centralized in `src/index.ts`
- **Styling**: `*.module.css` is self-contained; theme tokens come from `var(--wb-*)`

## Public API Summary

- Components: `Button` <- `./components/Button` (`ButtonProps`, `ButtonVariant`, `ButtonSize`)
- Components: `Pill` <- `./components/Pill` (`PillProps`, `PillTone`)
- Components: `Toast` <- `./components/Toast`
- Components: `Modal` <- `./components/Modal` (`ModalProps`)
- Components: `Spinner` <- `./components/Spinner` (`SpinnerProps`)
- Components: `Skeleton`, `SkeletonTheme` <- `./components/Skeleton` (`SkeletonProps`)
- Icons: `./icons`

Loading skeletons standardize on `react-loading-skeleton` themed via the root `SkeletonTheme`. Do not introduce custom keyframe gradients for skeleton placeholders.

## Subpath Imports

- `@ninide/ui-primitives/client` — slot registration entrypoint invoked by `@ninide/ui-runtime`
- `@ninide/ui-primitives/invariant` — development-time invariant helper

## Collaboration

1. **Type Extension**: Other packages extend slot contracts via `declare module "@ninide/ui-slots"`.
2. **Cross-Package Consumption**: Consumed through TypeScript path mappings and Vite aliases.
3. **Tokenized Styling**: Only consume `var(--wb-*)` theme tokens; never hardcode colors or spacing.

## TypeScript Configuration

Extends `src/ninide/workbench/contrib/tsconfig.base.client.json` and `build/tsconfigPackageBase.json`.

## Tests

Covered by the root Vitest configuration under `src/__tests__/`.
