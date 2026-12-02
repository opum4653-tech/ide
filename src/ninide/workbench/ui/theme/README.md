# @ninide/ui-theme

> 主题层。承载暗/亮主题、Tailwind 主题令牌、动效曲线、字体栈、间距尺度等设计系统变量。

## 角色与边界

本包是 NinIDE UI 插件体系下的一个独立子包,遵循 `src/ninide/workbench/ui/AGENTS.md` 中的约束:

- **命名**: `@ninide/ui-theme`,目录 `src/ninide/workbench/ui/ninide-ui-theme/`
- **注册面**: 仅通过 `./client` 子路径在 `SlotProvider` 挂载时调用 `apply()` 注入槽位;不在模块顶层副作用中注册 React 组件
- **可消费 API**: 所有运行时导出都集中在 `src/index.ts`,本文件汇总
- **样式**: `*.module.css` 由本包自包含;主题令牌跨包读取 `@ninide/ui-theme`

## 公共 API 摘要

_(本包未导出具体运行时 API,通常作为类型扩展点)_

> 完整签名见 `src/index.ts`。子路径导入:

- `@ninide/ui-theme/client` — 槽位注册入口,由 `@ninide/ui-runtime` 调用
- `@ninide/ui-theme/invariant` — 不变式同伴(开发态类型守卫)

## 协作方式

1. **类型扩展**: 若本包为槽位声明类型(如 `ui-slots`, `ui-settings-models`),其他包可通过 `declare module "@ninide/ui-slots"` 进行声明合并
2. **跨包消费**: `import { Foo } from "@ninide/ui-other"`,路径别名由 `scripts/sync-ui-aliases.mjs` 自动维护
3. **样式互通**: 仅消费主题令牌(`var(--wb-*)`);不在本包硬编码颜色 / 间距

## TypeScript 配置

本包继承 `src/ninide/workbench/ui/tsconfig.base.client.json`,后者再继承 `tsconfig.base.json`。
自身 `paths` 由 `sync-ui-aliases.mjs` 自动注入,无需手工维护。

## 测试

本包与根项目共用 vitest 配置。若新增组件,推荐在 `src/__tests__/` 下添加组件渲染或交互测试。

## 参考

- `src/ninide/workbench/ui/AGENTS.md` — UI 包整体约定
- `deepseek-harness/packages/client/*` — 子包分桶与命名参考

## Default theme palette

The Light Modern and Dark Modern workbench colors are mapped from the official VS Code theme sources:

- [Light Modern](https://github.com/microsoft/vscode/blob/main/extensions/theme-defaults/themes/light_modern.json)
- [Dark Modern](https://github.com/microsoft/vscode/blob/main/extensions/theme-defaults/themes/dark_modern.json)

VS Code is distributed under the MIT License; see the [Microsoft/vscode license](https://github.com/microsoft/vscode/blob/main/LICENSE.txt).

## Titlebar menus

The titlebar uses VS Code's upstream menubar styles with NinIDE's theme tokens. VS Code's menu behavior depends on internal workbench services, so the existing React actions, state, and keyboard handling remain in place.

## Dropdown menus

The upstream CSS files are copied unmodified with their original filenames into `src/styles/` and imported by `globals.css`:

- [Core dropdown styles](https://github.com/microsoft/vscode/blob/b2468ac8db8fbac4fcead2df0ebbdc9b2b5b0d02/src/ninide/base/browser/ui/dropdown/dropdown.css) (`dropdown.css`)
- [Core menubar styles](https://github.com/microsoft/vscode/blob/b2468ac8db8fbac4fcead2df0ebbdc9b2b5b0d02/src/ninide/base/browser/ui/menu/menubar.css) (`menubar.css`)
- Microsoft’s upstream `LICENSE.txt` is included alongside them.
- [Core menu behavior](https://github.com/microsoft/vscode/blob/main/src/ninide/base/browser/ui/menu/menu.ts)

NinIDE maps VS Code CSS variables to its active theme tokens. The core menu is not published as a standalone React package and depends on internal VS Code services, so existing React actions and state remain in place rather than vendoring an incomplete runtime.
