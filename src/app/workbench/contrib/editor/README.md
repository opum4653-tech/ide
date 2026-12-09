# @ninide/ui-editor

> Editing layer (Phase C). Rich-text / Markdown editor built on [TipTap](https://tiptap.dev/), bridged with read-only rendering layer `@ninide/ui-markdown` via pure functions in `markdownBridge`.

## Why Two Editor Paths

NinIDE maintains two deliberate paths for session bodies without merging them:

| Scenario | Component | Reason |
| --- | --- | --- |
| Read-only / streaming rendering | `@ninide/ui-markdown` (`react-markdown`) | Agent streaming output should not mutate a rich-text doc model every frame, which causes caret and scroll jitter |
| Structured editing | `TiptapEditor` in this package | Tables, task lists, diagrams, and math require a real document tree |

Both convert via `markdownToHtml` / `htmlToMarkdown` with round-trip idempotency (verified in `src/__tests__/markdownBridge.test.ts`).

## Installation & Usage

```ts
// Component
import { TiptapEditor } from "@ninide/ui-editor";

// Slot registration entrypoint (called by @ninide/ui-runtime)
import { apply } from "@ninide/ui-editor/client";

// Editor prose & typography styles (includes KaTeX CSS), imported once at app entry
import "@ninide/ui-editor/styles";
```

## Quick Start

```tsx
import { useState } from "react";
import { TiptapEditor } from "@ninide/ui-editor";

export function NotePanel() {
  const [markdown, setMarkdown] = useState("# Title\n\nStart writing");
  return (
    <TiptapEditor
      value={markdown}
      format="markdown"
      placeholder="Type / for commands"
      onChange={setMarkdown}
      onRequestLink={(current) => window.prompt("Link URL", current ?? "https://")}
    />
  );
}
```

## Streaming Writes into Editor

```tsx
import { useState } from "react";
import type { Editor } from "@tiptap/core";
import { TiptapEditor, useEditorStream } from "@ninide/ui-editor";

export function StreamingDoc() {
  const [editor, setEditor] = useState<Editor | null>(null);
  const stream = useEditorStream(editor, { onFinish: (full) => save(full) });

  return (
    <>
      <button onClick={() => stream.reset()}>Regenerate</button>
      <TiptapEditor value="" onReady={setEditor} />
      {/* In agent event loop: stream.append(chunk); on end: stream.finish(); */}
    </>
  );
}
```

During `append()`, only plain text nodes are inserted so document structure, scroll position, and caret remain stable; on `finish()`, accumulated Markdown is parsed once into structured blocks (`TiptapEditor.test.tsx`).

## Extension Configuration

```tsx
<TiptapEditor
  extensions={{
    table: { rows: 3, cols: 3 },  // false = disabled
    math: true,                    // KaTeX inline / block math
    mermaid: true,                 // ```mermaid diagram node
    allowImages: true,             // enable image nodes
    codeHighlight: true,           // lowlight syntax highlighting
  }}
  mention={{ getItems: (query) => searchWorkspace(query) }}
/>
```

`buildEditorExtensions()` is a pure function yielding deterministic extension ordering, covered by unit tests in `src/__tests__/editorCore.test.ts`.

## Slots

| Slot | kind | scope | payload | Description |
| --- | --- | --- | --- | --- |
| `editor.body` | single | session-maybe | Component | Main editor component, defaults to `TiptapEditor` |
| `editor.toolbar` | list | session-maybe | `EditorToolbarAction` | Extra toolbar buttons alongside built-in controls |
| `editor.slash-commands` | list | session-maybe | `EditorSlashCommandContribution` | Extra `/` menu commands alongside built-in commands |
| `editor.mention-sources` | list | session-maybe | `EditorMentionSource` | `@` completion sources; automatically enables `@` mentions when provided |

All three extension points are consumed directly by `TiptapEditor` (`src/lib/useEditorSlots.ts`). When running standalone without a runtime kernel, they gracefully degrade to empty sets.

### Plugin Contribution Example

```ts
import { defineExtension } from "@ninide/plugin-sdk";

export default defineExtension({
  manifest: { name: "word-count", version: "1.0.0", description: "Word count" },
  setup(api) {
    api.registerSlot("editor.toolbar", "list", "root", {
      id: "word-count",
      label: "Word Count",
      icon: "#",
      run: (editor) => alert(editor.getText().length),
    });
    api.registerSlot("editor.slash-commands", "list", "root", {
      id: "callout",
      title: "Callout",
      group: "Plugin",
      run: ({ editor }) => editor.chain().focus().insertContent("> Note\n").run(),
    });
    api.registerSlot("editor.mention-sources", "list", "root", {
      id: "symbols",
      getItems: (query) => myIndex.search(query),
    });
  },
});
```

Contract notes: built-in commands win on `id` collision; `/xxx` trigger range is removed before `run` executes; errors thrown in `run` / `isActive` / `isDisabled` are isolated so they do not crash the editor.

## Why Not `@tiptap/extension-code-block-lowlight`

That package imports `"highlight.js/lib/core"` directly from its own directory, which resolves to root `highlight.js@10` under strict pnpm isolation (without `exports` subpath maps) and fails under Node ESM. Instead, this package implements a lightweight decoration extension (`src/extensions/codeHighlight.ts`) depending only on `lowlight`.

## Testing

```bash
pnpm vitest run --config vitest.config.ts src/ninide/workbench/contrib/editor
```

- `markdownBridge.test.ts` — round-trip idempotency, streaming buffering, and external sync predicates
- `slashCommand.test.ts` / `mention.test.ts` — trigger detection and filtering/sorting
- `suggestionPopup.test.ts` — popup positioning and lifecycle
- `editorCore.test.ts` — headless Editor extension assembly and command mapping
- `editorContributions.test.ts` — pure logic across extension points (dedup, fault tolerance, defaults)
- `editorSlotWiring.test.tsx` — live kernel + plugin bridge slot visibility integration
- `TiptapEditor.test.tsx` / `EditorToolbar.test.tsx` / `SuggestionMenu.test.tsx` / `MermaidNodeView.test.tsx` — React interaction tests

Because jsdom lacks `Range.getClientRects`, ProseMirror's `coordsAtPos` requires zero-rect shims during tests via `src/test-shims/prosemirror-jsdom.ts` (Chromium handles this natively at runtime).
