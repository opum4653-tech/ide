 




import { defineExtension } from "@ninide/plugin-sdk";

export default defineExtension({
  manifest: {
    name: "ninide-plugin-hello",
    version: "0.16.0",
    description: "Registers a 'Hello' scene tab on HomePage that triggers a greeting alert when clicked.",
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
