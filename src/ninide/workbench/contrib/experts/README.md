# @ninide/ui-experts

> Experts configuration layer. Manages scenario-based expert templates, prompts, skills, and connectors.

## Role and Boundaries

This package is an independent subpackage under the NinIDE workbench UI plugin architecture, following the rules in `src/ninide/workbench/ui/AGENTS.md`:

- **Package Name**: `@ninide/ui-experts`, directory `src/ninide/workbench/contrib/experts/`
- **Registration Surface**: Only injects slots via the `./client` subpath by calling `apply()` when `SlotProvider` mounts; never registers React components with top-level module side effects
- **Public API**: All runtime exports are centralized in `src/index.ts`, summarized below
- **Styling**: `*.module.css` files are self-contained; theme tokens are consumed across packages from `@ninide/ui-theme`

## Public API Summary

- Components: `ExpertsPanel` <- `./ExpertsPanel`
- Components: `MarketPills` <- `./MarketHeader`
- Types: `MarketTab` <- `./MarketHeader`
- Components: `ExpertsTab` <- `./experts/ExpertsTab`
- Components: `ExpertCard` <- `./experts/ExpertCard`
- Components: `ExpertDetailModal` <- `./experts/ExpertDetailModal`
- Components: `FeaturedScenes` <- `./experts/FeaturedScenes`
- Components: `MyExpertsEmpty` <- `./experts/MyExpertsEmpty`
- Components: `SkillsTab` <- `./skills/SkillsTab`
- Components: `SkillCatalogCard` <- `./skills/SkillCatalogCard`
- Components: `SkillCard` <- `./skills/SkillCard`
- Components: `SkillDetailModal` <- `./skills/SkillDetailModal`
- Components: `ImportSkillModal` <- `./skills/ImportSkillModal`
- Components: `ConnectorsTab` <- `./connectors/ConnectorsTab`
- Types: `ConnectorAuthState` <- `./connectors/ConnectorsTab`
- Components: `ConnectorCard` <- `./connectors/ConnectorCard`
- Components: `ConnectorDetailModal` <- `./connectors/ConnectorDetailModal`
- Components: `ConnectorTokenForm` <- `./connectors/ConnectorTokenForm`
- Components: `ConnectorAuthModal` <- `./connectors/ConnectorAuthModal`
- Components: `ConnectorQrModal` <- `./connectors/ConnectorQrModal`
- Components: `McpModal` <- `./connectors/McpModal`
- Components: `McpConfigEditor` <- `./connectors/McpConfigEditor`
- Components: `ConnectorIcon` <- `./shared/ConnectorIcon`
- Components: `LetterAvatar` <- `./shared/LetterAvatar`
- Components: `ThumbImg` <- `./shared/ThumbImg`
- Components: `Chip, SegmentTabs, ScrollRow` <- `./shared/ui`
- Catalog: `CONNECTOR_LIST` <- `./data/connectorsCatalog`
- Catalog: `FEATURED_SCENES` <- `./data/featuredScenes`
- Catalog: `SKILL_CATEGORIES` <- `./data/skillsCatalog`

> See `src/index.ts` for full signatures. Subpath imports:

- `@ninide/ui-experts/client` — slot registration entrypoint invoked by `@ninide/ui-runtime`
- `@ninide/ui-experts/invariant` — invariant companion (development-time type guards)

## Collaboration Patterns

1. **Type Augmentation**: If a package declares slot types (e.g., `ui-slots`, `ui-settings-models`), other packages can extend them via `declare module "@ninide/ui-slots"`
2. **Cross-package Imports**: `import { Foo } from "@ninide/ui-other"`, with path aliases maintained in `build/tsconfigPackageBase.json`
3. **Theme Interop**: Consume only theme tokens (`var(--wb-*)`); never hardcode colors or spacing in this package

## TypeScript Configuration

This package inherits from `src/ninide/workbench/contrib/tsconfig.base.client.json`, which extends `build/tsconfigBase.json`. Workspace path aliases are inherited from `build/tsconfigPackageBase.json`.

## Testing

Shares the root Vitest configuration. When adding new components, add rendering or interaction tests under `src/__tests__/`.

## References

- `src/ninide/workbench/ui/AGENTS.md` — Workbench UI package conventions
