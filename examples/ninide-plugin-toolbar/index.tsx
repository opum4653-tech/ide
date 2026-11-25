 


import { defineExtension } from "@ninide/plugin-sdk";

export default defineExtension({
  manifest: {
    name: "ninide-plugin-toolbar",
    version: "0.16.0",
    description: "在 Composer 工具栏注入「插入时间戳」按钮。",
    author: "NinIDE Team",
    contributes: {
      slots: [
        {
          name: "composer.toolbar.action",
          kind: "list",
          scope: "session",
        },
      ],
    },
  },
  setup: (api) => {
    api.registerSlot("composer.toolbar.action", "list", "session", {
      id: "insert-timestamp",
      label: "插入时间戳",
      onClick: (ctx) => {
        const ts = new Date().toISOString();
        ctx?.insertText?.(`\n[${ts}]\n`);
      },
    });
  },
});
