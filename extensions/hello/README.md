# ninide-plugin-hello

Minimal sample NinIDE plugin — registers a "Hello" scene tab in HomePage.

## Files

- `manifest.json` — plugin metadata (`name` / `version` / `description` / `contributes`)
- `index.tsx` — plugin entrypoint using `defineExtension` to register a UI slot

## Usage

```bash
# Development mode: copy into ~/ninide-plugins/ninide-plugin-hello/
mkdir -p ~/ninide-plugins/ninide-plugin-hello
cp manifest.json index.tsx ~/ninide-plugins/ninide-plugin-hello/
pnpm dev
```

## Example

```typescript
defineExtension({
  manifest: { name: "ninide-plugin-hello", version: "0.15.0", ... },
  setup: (api) => {
    api.registerSlot("home.scene.tab", "list", "root", {
      id: "hello-world-tab",
      label: "Hello",
      onActivate: () => alert("Hello, World!"),
    });
  },
});
```

When loaded, a "Hello" tab appears in HomePage and triggers an alert when clicked.
