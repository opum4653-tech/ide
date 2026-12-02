# ninide-plugin-slash

Registers a `/greet <name>` slash command that outputs `Hello, Alice!` when triggered in the composer.

## Files

- `manifest.json`
- `index.tsx`
- `README.md`

## Usage

```text
/greet Alice    ->  Hello, Alice!
/greet          ->  Hello, World!
```

## Command Registration

Registered via `api.registerCommand(id, label, onExecute)` where `onExecute` receives optional `args`.
