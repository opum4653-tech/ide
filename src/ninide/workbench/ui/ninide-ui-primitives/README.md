# @ninide/ui-primitives

> 原子组件层。承载按钮、输入框、卡片、徽标、Tabs、Tooltip 等无业务语义的可复用基础组件。

## 角色与边界

本包是 NinIDE UI 插件体系下的一个独立子包,遵循 `src/ninide/workbench/ui/AGENTS.md` 中的约束:

- **命名**: `@ninide/ui-primitives`,目录 `src/ninide/workbench/ui/ninide-ui-primitives/`
- **注册面**: 仅通过 `./client` 子路径在 `SlotProvider` 挂载时调用 `apply()` 注入槽位;不在模块顶层副作用中注册 React 组件
- **可消费 API**: 所有运行时导出都集中在 `src/index.ts`,本文件汇总
- **样式**: `*.module.css` 由本包自包含;主题令牌跨包读取 `@ninide/ui-theme`

## 公共 API 摘要

- 值/组件: `Button` ← `./components/Button`
- 类型契约: `ButtonProps, ButtonVariant, ButtonSize` ← `./components/Button`
- 值/组件: `Pill` ← `./components/Pill`
- 类型契约: `PillProps, PillTone` ← `./components/Pill`
- 值/组件: `Toast` ← `./components/Toast`
- 值/组件: `Modal` ← `./components/Modal`
- 类型契约: `ModalProps` ← `./components/Modal`
- 值/组件: `Spinner` ← `./components/Spinner`
- 类型契约: `SpinnerProps` ← `./components/Spinner`
- 值/组件: `Skeleton`, `SkeletonTheme` ← `./components/Skeleton`
- 类型契约: `SkeletonProps` ← `./components/Skeleton`
- 整模块透传: `./icons`

加载占位统一使用 `react-loading-skeleton`；页面通过 `Skeleton` 渲染占位，并由宿主根节点的 `SkeletonTheme` 提供主题颜色。不要为骨架屏新增自定义动画或渐变样式。

> 完整签名见 `src/index.ts`。子路径导入:

- `@ninide/ui-primitives/client` — 槽位注册入口,由 `@ninide/ui-runtime` 调用
- `@ninide/ui-primitives/invariant` — 不变式同伴(开发态类型守卫)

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
