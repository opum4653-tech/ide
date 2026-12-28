# @ninide/ui-library

Library — unified entry point for user assets (My Files / Knowledge Base / Cloud Storage / Inspiration), with **extensible plugin-registered sections**.

## Structure

```
LibraryPage
├── Left: Section Navigation (from `library.section` slot, sorted by meta.order)
└── Right: Active Section Content (section provides heading / empty state inside .placeholder-page--panel)
```

## Slots

| Slot | kind | Consumer | Description |
| --- | --- | --- | --- |
| `placeholder.library` | single | `PlaceholderPage` (Library / More / Inspiration routes) | Full page override point for plugins |
| `library.section` | list | `LibraryPage` | Section bus shared by the 4 built-in sections and plugins |

## Adding a Section (Plugin)

```tsx
import { defineLibrarySection } from "@ninide/ui-library";

export const MySection = defineLibrarySection(
  { id: "team-wiki", label: "Team Wiki", icon: "generic", order: 15 },
  function MySection({ onToast, cwd }) {
    return <TeamWiki onToast={onToast} cwd={cwd} />;
  },
);

// apply(ctx):
ctx.slots.register(
  { name: "library.section", kind: "list", scope: "root", id: "team-wiki", registrant: "my-plugin" },
  MySection as never,
);
```

`defineLibrarySection` attaches metadata directly to the component so slot registrations remain pure components (per `src/ninide/workbench/ui/AGENTS.md`) while providing navigation `label`, `icon`, and `order`. Only icon IDs are needed rather than coupling plugins to an icon registry.
