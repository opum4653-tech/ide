 


import { defineExtension } from "@ninide/plugin-sdk";

export default defineExtension({
  manifest: {
    name: "ninide-plugin-slash",
    version: "0.16.0",
    description: "Registers the /greet <name> slash command.",
    author: "NinIDE Team",
    contributes: {
      slots: [],
      commands: [
        { id: "greet", label: "/greet — Print greeting", shortcut: "/greet" },
      ],
    },
  },
  setup: (api) => {
    api.registerCommand("greet", "/greet", (ctx?: { args?: string }) => {
      const name = ctx?.args ?? "World";
      // eslint-disable-next-line no-console
      console.log(`Hello, ${name}!`);
    });
  },
});
