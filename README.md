# NinIDE

Autonomous AI Integrated Development Environment built on Electron, React, and Moon.

## Overview

NinIDE is an autonomous AI desktop IDE engineered for seamless local execution. It provides a full-featured desktop interface for AI-assisted coding, workspace navigation, multi-agent collaboration, and rich interactive previews.

## Getting Started

### Prerequisites

- **Node.js**: v22+
- **pnpm**: v11+
- **Electron**: v44 (included in workspace)

### Development

To start the desktop application in local development mode:

```bash
pnpm dev
```

This launches the Electron desktop shell with hot-module replacement and instant UI preview.

### Build

To bundle the application:

```bash
pnpm build
```

To package for Windows:

```bash
pnpm electron:dir:win
```

## Architecture

- **Main Process**: `src/ninide/code/electronMain/` — Background orchestration, IPC, and workspace services.
- **Preload**: `src/ninide/code/electronPreload/` — Typed IPC allowlist bridge.
- **Renderer**: `src/ninide/workbench/browser/` + `contrib/` — React desktop UI, canvas, editor, and chat.
- **Packages**: `packages/` — Modular workspace libraries under the `@ninide/*` scope.
- **Native host**: `crates/` — Rust `ninide-host-core` and related subsystems.

## License

MIT
