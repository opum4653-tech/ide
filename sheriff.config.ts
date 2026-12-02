 


































import type { SheriffConfig } from "@softarc/sheriff-core";

export const sheriffConfig: SheriffConfig = {
   
  version: 1,

   
   
  tagging: {
     
    "packages/runtime/pluginSdk/src": ["plugin:sdk"],
    "packages/runtime/pluginHost/src": ["plugin:host"],

     
    "electron/main/host/hostModules/bootstrap": ["microkernel:bootstrap"],
    "electron/main/host/hostModules/facade": ["microkernel:facade"],
    "electron/main/host/hostModules": ["microkernel:host-modules"],
    "electron/main/host/extensions": ["microkernel:extensions"],
    "electron/main/host/piResources": ["microkernel:pi-resources"],
    "electron/main/host/piBridge": ["microkernel:pi-bridge"],
    "electron/main/host": ["microkernel:agent"],

     
    "electron/main/deepseek": ["dsh:residual"],

     
    "electron/main/ipc": ["ipc:adapter"],

     
    "src/ninide/workbench/ui/conversation/src": ["ui:conversation"],
    "src/ninide/workbench/ui/workbench/src": ["ui:workbench"],
    "src/ninide/workbench/ui/experts/src": ["ui:experts"],
    "src/ninide/workbench/ui/settings/src": ["ui:settings"],
    "src/ninide/workbench/ui/sidebar/src": ["ui:sidebar"],
    "src/ninide/workbench/ui/ninide-ui-email/src": ["ui:email"],
    "src/ninide/workbench/ui/runtime/src": ["ui:runtime"],

     
     
     
    "src/lib/agent/piClient.ts": ["core:agent-rpc"],
    "src/lib/agent/piSessionEvents.ts": ["core:agent-rpc"],
    "src/lib/agent": ["core:agent"],
    "src/stores/sessionStore.ts": ["core:ui-state"],
    "src/stores": ["core:ui-state"],
    "src/lib/platform/loadingTips.ts": ["core:platform"],
    "src/lib/security/commandRisk.ts": ["core:platform"],
    "src/lib/files/extractText.ts": ["core:platform"],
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
