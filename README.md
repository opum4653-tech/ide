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

- **Main Process**: `src/app/code/electronMain/` — Unified Brain (`host/agent/brain/`), IPC, Browser engine, and workspace services.
- **Preload**: `src/app/code/electronPreload/` — Typed IPC allowlist bridge.
- **Renderer**: `src/app/workbench/browser/` + `src/app/workbench/contrib/` — React desktop UI, editor, split panes, and chat.
- **Packages**: `packages/` — Modular workspace libraries under the `@app/*` scope.
- **Documentation**: Start at [`docs/README.md`](./docs/README.md) and [`docs/UNIFIED_BRAIN_A_TO_Z.md`](./docs/UNIFIED_BRAIN_A_TO_Z.md) (and read [`AGENTS.md`](./AGENTS.md) before coding).

## License

MIT
