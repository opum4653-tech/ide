 


































import type { SheriffConfig } from "@softarc/sheriff-core";

export const sheriffConfig: SheriffConfig = {
   
  version: 1,

   
   
  tagging: {
     
    "packages/runtime/ninide-plugin-sdk/src": ["plugin:sdk"],
    "packages/runtime/ninide-plugin-host/src": ["plugin:host"],

     
    "electron/main/agent/host-modules/bootstrap": ["microkernel:bootstrap"],
    "electron/main/agent/host-modules/facade": ["microkernel:facade"],
    "electron/main/agent/host-modules": ["microkernel:host-modules"],
    "electron/main/agent/host-modules/profile": ["microkernel:profile"],
    "electron/main/agent/host-modules/lifecycle": ["microkernel:lifecycle"],
    "electron/main/agent/extensions": ["microkernel:extensions"],
    "electron/main/agent/pi-resources": ["microkernel:pi-resources"],
    "electron/main/agent/pi-bridge": ["microkernel:pi-bridge"],
    "electron/main/agent": ["microkernel:agent"],

     
    "electron/main/deepseek": ["dsh:residual"],

     
    "electron/main/ipc": ["ipc:adapter"],

     
    "src/ninide/workbench/ui/ninide-ui-conversation/src": ["ui:conversation"],
    "src/ninide/workbench/ui/ninide-ui-workbench/src": ["ui:workbench"],
    "src/ninide/workbench/ui/ninide-ui-experts/src": ["ui:experts"],
    "src/ninide/workbench/ui/ninide-ui-settings/src": ["ui:settings"],
    "src/ninide/workbench/ui/ninide-ui-sidebar/src": ["ui:sidebar"],
    "src/ninide/workbench/ui/ninide-ui-email/src": ["ui:email"],
    "src/ninide/workbench/ui/ninide-ui-runtime/src": ["ui:runtime"],

     
     
     
    "src/lib/agent/pi-client.ts": ["core:agent-rpc"],
    "src/lib/agent/pi-session-events.ts": ["core:agent-rpc"],
    "src/lib/agent": ["core:agent"],
    "src/stores/session-store.ts": ["core:ui-state"],
    "src/stores": ["core:ui-state"],
    "src/lib/platform/loading-tips.ts": ["core:platform"],
    "src/lib/security/command-risk.ts": ["core:platform"],
    "src/lib/files/extract-text.ts": ["core:platform"],
    "src/lib": ["core:lib"],
  },

   
   
   
   
   
   
   
   
   
   
   
   
   
   
   
   
   
   
  depRules: {
     
    "plugin:sdk": ["microkernel:host-modules"],
    "plugin:host": [
      "plugin:sdk",
      "microkernel:host-modules",
    ],

     
    "microkernel:agent": ["plugin:sdk", "microkernel:host-modules", "ipc:adapter"],
    "microkernel:host-modules": ["plugin:sdk", "microkernel:facade"],
    "microkernel:bootstrap": ["microkernel:host-modules", "microkernel:facade"],
    "microkernel:facade": ["microkernel:host-modules"],
    "microkernel:profile": ["microkernel:host-modules"],
    "microkernel:lifecycle": ["microkernel:host-modules"],
    "microkernel:extensions": ["plugin:sdk", "microkernel:host-modules"],
    "microkernel:pi-resources": ["plugin:sdk", "microkernel:host-modules"],
    "microkernel:pi-bridge": ["plugin:sdk", "microkernel:host-modules"],

     
    "dsh:residual": [
      "plugin:sdk",
      "microkernel:host-modules",
      "microkernel:facade",
    ],

     
    "ipc:adapter": ["microkernel:host-modules", "microkernel:facade"],

     
    "ui:conversation": ["core:agent-rpc", "core:agent", "core:ui-state", "core:platform", "core:lib"],
    "ui:workbench": ["core:agent-rpc", "core:agent", "core:ui-state", "core:platform", "core:lib"],
    "ui:experts": ["core:agent-rpc", "core:agent", "core:ui-state", "core:platform", "core:lib"],
    "ui:settings": ["core:agent-rpc", "core:agent", "core:ui-state", "core:platform", "core:lib"],
    "ui:sidebar": ["core:agent-rpc", "core:ui-state", "core:platform", "core:lib"],
    "ui:email": ["core:agent-rpc", "core:ui-state", "core:platform", "core:lib"],
    "ui:runtime": ["core:agent-rpc", "core:ui-state", "core:platform", "core:lib"],
  },
};
