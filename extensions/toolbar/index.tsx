 


import { defineExtension } from "@ninide/plugin-sdk";

export default defineExtension({
  manifest: {
    name: "ninide-plugin-toolbar",
    version: "0.16.0",
    description: "Injects an 'Insert Timestamp' action button into the Composer toolbar.",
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
      label: "Insert Timestamp",
      onClick: (ctx) => {
        const ts = new Date().toISOString();
        ctx?.insertText?.(`\n[${ts}]\n`);
      },
    });
  },
});
