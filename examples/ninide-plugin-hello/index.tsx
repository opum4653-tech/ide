 




import { defineExtension } from "@ninide/plugin-sdk";

export default defineExtension({
  manifest: {
    name: "ninide-plugin-hello",
    version: "0.16.0",
    description: "在 HomePage 注册一个 'Hello' 场景 tab，点击弹出问候。",
    author: "NinIDE Team",
    contributes: {
      slots: [
        {
          name: "home.scene.tab",
          kind: "list",
          scope: "root",
        },
      ],
    },
  },
  setup: (api) => {
    api.registerSlot("home.scene.tab", "list", "root", {
      id: "hello-world-tab",
      label: "Hello",
      onActivate: () => {
        // eslint-disable-next-line no-alert
        if (typeof window !== "undefined") window.alert("Hello, World!");
      },
    });
  },
});
