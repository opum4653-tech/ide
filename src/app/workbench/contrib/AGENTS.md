# src/ninide/workbench/contrib — UI plugin tier

Browser-side product UI packages. Each child owns one self-contained UI
domain; composition happens through the slot system in
`@ninide/ui-runtime`, which wraps the renderer-host SlotCore provided
by `@ninide/renderer-host`. This tier mirrors the deepseek-harness
`packages/client/*` pattern (per-feature packages, slot-only composition,
declarative shell registration) and reuses NinIDE's existing
`@ninide/renderer-host` for the slot core / IPC / event-bus plumbing so
product UI ships without recreating the load-and-compose machinery.

## Conventions

- **Name:** `@ninide/ui-<domain>`, directory
  `src/ninide/workbench/contrib/<domain>/`. The package scope encodes "ui";
  the folder uses the plain domain name (VS Code-style, no hyphens).
- **Registration surfaces:**
  1. Workspace/`pnpm-workspace` discovery for the contrib package
  2. App-side declaration in `src/ninide/workbench/browser/App.tsx`'s
     SlotTree mount (or via `@ninide/ui-runtime`'s auto-discovery)
  3. Root `package.json` / `tsconfig.json` path aliases kept in sync with
     existing workspace tooling

- **Slot-only composition.** A package composes UI only through
  `ctx.slots.register({ name, children?, store?, inject? }, Component)` —
  no global singletons, no manual DOM mounting, no React Context outside
  the `useStore` / framework-injected hooks.
- **Component props are the four shares**, all derived from the SlotMap
  declaration. The runtime package merges the global + session standard
  kit hooks (`useSession`, `useSessions`, `useWorkspaces`,
  `useStore`) into `PropsRuntime`. The store seat comes from a
  `defineStore({ init, actions, persist? })` factory declared at the
  register site. The inject face comes from the registrant's `inject(ctx)`
  closure.
- **Reactivity ladder.** All live data that survives remounts goes through
  a store; data shared across slots goes through a registered provide
  service (`ctx.sessions.provide(...)` etc.); per-render data goes
  through owner props.
- **No global React context.** The `<SlotProvider>` at the app root is
  the only place where `@ninide/ui-runtime` exposes a top-level
  provider. Below that, every component reads from props or framework
  hooks.
- **Pre-Creation Theme, Card & Overlay Review (MANDATORY):** Before creating or
  modifying any UI component, card, modal, or stylesheet, read
  `src/app/workbench/browser/styles/globals.css`, `tokens.css`, `modals.css`,
  `settings.css`, and `messages.css`. Never hardcode dark-only or light-only
  colors on overlays/cards/buttons (use Day/Dark semantic `--wb-bg-*`,
  `--wb-card-bg`, `--wb-card-hover-bg`, `--wb-text-*` tokens); cards, tiles, and
  option boxes MUST NEVER use any borders anywhere (`border: none`,
  `box-shadow: none` — never simulate card borders via `outline` or `inset box-shadow`);
  buttons remain borderless (`--wb-button-border`) and internal list dividers use
  `--wb-divider*` hairlines; clear `top: var(--ob-titlebar-height, 32px)` on
  any fullscreen overlay/lightbox so Windows `titleBarOverlay` controls never
  cover buttons; and verify both Day Mode and Dark Mode.
- **Uniform UI & Code Structure (MANDATORY):** Every contrib UI package MUST
  follow one identical TSX & CSS structure — use `@ninide/ui-primitives`
  (`Select`, `DropdownMenu`, `Button`, `Tooltip`) for controls (never raw
  `<select>` elements), use `settings-section` / `settings-section__title` /
  `settings-group-heading` / `settings-group__row` for settings surfaces, and
  keep all typography (`--wb-font-size-*`), card/divider tokens (`--wb-card-*`,
  `--wb-divider*`), and dropdown styles (`dropdown.css` rounded menus with
  trigger gap) strictly single-source.
- **4-Pillar Skeleton Loading & Card Structure Parity (MANDATORY):** Any view,
  section, or widget that fetches async data or lazy-loads content MUST render
  all four official pillars from `@app/primitives` (`Skeleton`,
  `SkeletonShapeBlock`, `SkeletonCard`, `SkeletonCardGrid`, backed by
  `react-loading-skeleton` via `globals.css` — never custom CSS `@keyframes`,
  never raw `"Loading..."` strings, and never showing an empty state while
  `loading === true`):
  1. **Skeleton Loading UI:** Match the complete loaded page/panel structure
     (including hero/header + grid/list/Suspense fallbacks like
     `PlaceholderPage`).
  2. **Content Placeholder:** Use layout-matched presets (`chat-thread`,
     `settings-group`, `settings-rows`, `entry-list`, `list-item`, `table-row`,
     `diff-lines`, `preview-page`, `sheet-grid`, `accordion-list`, `panel`,
     `chart`) and pass `inline` on inline text/counter skeletons (`<Skeleton inline />`).
  3. **Shimmer Effect:** Rely solely on `globals.css` opaque Light/Dark tokens
     (`--wb-skeleton-base`, `--wb-skeleton-highlight`, `--wb-skeleton-card-bg`,
     `--wb-skeleton-duration`, `--wb-skeleton-radius`). Ensure loading containers
     do not dim with low `opacity`.
  4. **Skeleton Card:** Always pick the variant that mirrors the actual card CSS
     (`media`, `catalog`, `feature`, `row`, `project`, `assistant`, `directory`,
     `showcase`), or add a matching borderless variant to
     `src/app/workbench/contrib/ui/primitives/src/components/SkeletonCard.tsx`
     when introducing a new card shape. Reserve `<Spinner>` strictly for button
     busy states and live running steps.
- **CSS modules** (`*.module.css`) for component-local styles. Token-level
  styles live in `@ninide/ui-theme` (the only place `data-theme` and
  `--wb-*` CSS variables are touched). Global resets / utilities come
  from the host's `src/ninide/workbench/browser/styles/*`.
- **i18n keys** live in the package's `locales/<pkg>.json` (when the
  package ships its own vocabulary) and are bound through
  `@ninide/ui-locale`'s `bindNamespace()`. The `@ninide/ui-locale`
  package holds the shared common vocabulary.

## Package layout (template)

Every package ships this minimal skeleton — copy / paste to start a new
`ui-*`:

```
src/ninide/workbench/contrib/<name>/
├── package.json
├── tsconfig.json
├── README.md
├── locales/<name>.json     (optional)
└── src/
    ├── index.ts            (browser entry; exports `apply` and any
                             public types — products and third-party
                             plugins import from here)
    ├── client.ts           (SlotCore registration body; called by
                             ui-runtime when the package is mounted)
    ├── invariant.ts        (debug-only invariant companion; no-op when
                             no runtime invariants apply)
    └── ...                 (component-local modules)
```

## `apply` contract

Every `@ninide/ui-*` package exports a function-plugin `apply(ctx,
config?)` from its `src/index.ts`. `@ninide/ui-runtime` invokes
`apply` once per mounted instance, on a renderer-context that already
has `ctx.slots`, `ctx.sessions`, `ctx.workspaces`, `ctx.theme`,
`ctx.locale`, and `ctx.events`. The `apply` body is the only place
that may call `ctx.slots.register(...)` — components do not mount
themselves.

The function form mirrors the renderer-host `RendererPlugin` shape so
that third-party `dsh.client` plugins continue to compose through the
same loader.

## Adding a new ui-* package

1. Copy the template directory above under `contrib/<name>/`.
2. Update `package.json` name (`@ninide/ui-<name>`) and add any
   workspace dependencies.
3. Update `tsconfig.json` references (only for workspace deps the
   package actually imports).
4. Confirm workspace discovery / path aliases (`pnpm-workspace.yaml`,
   root `tsconfig.json`, `electron.vite.config.ts`) include the package.
5. Implement `apply` in `src/index.ts` and the component(s) in
   `src/client.ts`.
6. Register the package in `src/ninide/workbench/browser/App.tsx`'s
   SlotTree (or via `@ninide/ui-runtime`'s `registerBuiltinUi()`).
7. Validate with `node scripts/verifyUiBoundaries.ts` when touching
   package boundaries.

## What this tier is NOT

- **Not a runtime replacement.** `@ninide/renderer-host` owns the
  slot core, IPC, plugin loader, and dsh.client compatibility. The
  `src/ninide/workbench/contrib/*` tier only adds product UI packages on top.
- **Not an internal-only seam.** Third-party UI plugins can ship against
  the same slot surface — composition is symmetric.
- **Not a replacement for capability packages.** Capability packages
  (e.g. `@ninide/capability-email`) own data and side-effects;
  `ui-*` packages own presentation. A capability ships a service that
  the relevant `ui-*` package consumes via `ctx.get(...)`.
