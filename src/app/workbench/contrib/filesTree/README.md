# @ninide/ui-files-tree

Tree file / knowledge base browser. Provides:

- Virtual scrolling (renders only visible nodes) — smooth with 10k+ nodes
- Multi-select (Cmd/Ctrl + click, Shift range selection)
- Drag-and-drop sorting / moving (HTML5 drag-and-drop delegated to host via `onMove`)
- Right-click context menu (host can inject menu items)
- Inline rename / create node
- Keyboard navigation (Up/Down move, Left/Right collapse/expand, Enter open)
- File icons mapped cleanly via VS Code Seti file icon rules by filename and extension

Registered to the `files.tree` slot and consumed by `@ninide/ui-files` or extensions.

## Contract

`apply(ctx)` only registers the slot; the component consumes data via props. The host is responsible for:
- Fetching tree data and passing `nodes`
- Handling `onOpen` / `onMove` / `onRename` / `onCreate` / `onDelete`
- Optionally injecting `renderContextMenu`

```tsx
<FileTree
  nodes={tree}
  selectedIds={selected}
  onSelect={setSelected}
  onOpen={(node) => openFile(node.path)}
  onMove={(src, dest) => moveNode(src, dest)}
/>
```
