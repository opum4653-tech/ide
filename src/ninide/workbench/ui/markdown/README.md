# @ninide/ui-markdown

> Markdown 渲染层。承载聊天与文档中的 Markdown 流式渲染、代码块高亮、Mermaid 图表。

## 角色与边界

本包是 NinIDE UI 插件体系下的一个独立子包,遵循 `src/ninide/workbench/ui/AGENTS.md` 中的约束:

- **命名**: `@ninide/ui-markdown`,目录 `src/ninide/workbench/ui/ninide-ui-markdown/`
- **注册面**: 仅通过 `./client` 子路径在 `SlotProvider` 挂载时调用 `apply()` 注入槽位;不在模块顶层副作用中注册 React 组件
- **可消费 API**: 所有运行时导出都集中在 `src/index.ts`,本文件汇总
- **样式**: `*.module.css` 由本包自包含;主题令牌跨包读取 `@ninide/ui-theme`

## 公共 API 摘要

- 值/组件: `Markdown` ← `./components/Markdown`
- 值/组件: `MarkdownInlineCode` ← `./components/MarkdownInlineCode`
- 值/组件: `MarkdownPre` ← `./components/MarkdownPre`
- 值/组件: `MarkdownPreMermaid` ← `./components/MarkdownPreMermaid`
- 值/组件: `CodeBlockActions` ← `./components/CodeBlockActions`
- 类型契约: `MarkdownProps` ← `./components/Markdown`
- 值/组件: `preprocessMarkdown` ← `./components/preprocess`

> 完整签名见 `src/index.ts`。子路径导入:

- `@ninide/ui-markdown/client` — 槽位注册入口,由 `@ninide/ui-runtime` 调用
- `@ninide/ui-markdown/invariant` — 不变式同伴(开发态类型守卫)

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
