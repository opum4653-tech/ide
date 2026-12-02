# ninide-plugin-toolbar

Injects an "Insert Timestamp" button into the Composer toolbar.

## Files

- `manifest.json`
- `index.tsx`
- `README.md`

## Behavior

Adds an "Insert Timestamp" action to the Composer toolbar that inserts the current ISO timestamp at the cursor (`\n[2026-09-15T09:00:00.000Z]\n`).

## Slot Payload

`composer.toolbar.action` receives `{ id, label, icon, onClick, disabled? }` where `onClick` receives a `ComposerContext` containing `insertText(text)`.
