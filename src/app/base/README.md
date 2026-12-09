# NinIDE base

Reusable low-level TypeScript primitives shared by NinIDE system layers.

`common/lifecycle.ts` is a scoped adaptation of Microsoft VS Code's
`src/vs/base/common/lifecycle.ts` at commit
`b2468ac8db8fbac4fcead2df0ebbdc9b2b5b0d02`. It provides only the disposable
contract, one-shot callbacks, and a disposable store; VS Code-specific tracking
and service dependencies are intentionally not included.

`common/layout.ts` adapts VS Code's `src/vs/base/common/layout.ts` at commit
`3c3f56db86a4034c108ae3642c8a58173d31b1ae`. It retains the upstream
one- and two-dimensional anchor placement rules without bringing in the
workbench's DOM services.

Its context-view height calculation also adapts the menu container sizing rule
from `src/vs/base/browser/ui/menu/menu.ts` at the same revision.

The adapted implementation is covered by NinIDE tests. The upstream MIT license
is retained in `LICENSE.txt`.
