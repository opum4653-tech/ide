 


































import type { SheriffConfig } from "@softarc/sheriff-core";

export const sheriffConfig: SheriffConfig = {
   
  version: 1,

   
   
  tagging: {
     
    "packages/runtime/pluginSdk/src": ["plugin:sdk"],
    "packages/runtime/pluginHost/src": ["plugin:host"],

     
    "src/ninide/code/electronMain/host/agent/composition": ["microkernel:bootstrap"],
    "src/ninide/code/electronMain/host/agent/composition/facade": ["microkernel:facade"],
    "src/ninide/code/electronMain/host/agent/mainAgent/core": ["microkernel:host-modules"],
    "src/ninide/code/electronMain/host/agent/tools": ["microkernel:extensions"],
    "src/ninide/code/electronMain/host/agent/ipc": ["ipc:adapter"],
    "src/ninide/code/electronMain/host/piResources": ["microkernel:pi-resources"],
    "src/ninide/code/electronMain/host/piBridge": ["microkernel:pi-bridge"],
    "src/ninide/code/electronMain/host": ["microkernel:agent"],

     
    "src/ninide/code/electronMain/deepseek": ["dsh:residual"],

     
    "src/ninide/code/electronMain/ipc": ["ipc:adapter"],

     
    "src/ninide/workbench/contrib/conversation/src": ["ui:conversation"],
    "src/ninide/workbench/contrib/workbench/src": ["ui:workbench"],
    "src/ninide/workbench/contrib/experts/src": ["ui:experts"],
    "src/ninide/workbench/contrib/settings/src": ["ui:settings"],
    "src/ninide/workbench/contrib/sidebar/src": ["ui:sidebar"],
    "src/ninide/workbench/contrib/email/src": ["ui:email"],
    "src/ninide/workbench/contrib/runtime/src": ["ui:runtime"],

    "src/ninide/workbench/browser/lib/agent/piClient.ts": ["core:agent-rpc"],
    "src/ninide/workbench/browser/lib/agent/piSessionEvents.ts": ["core:agent-rpc"],
    "src/ninide/workbench/browser/lib/agent": ["core:agent"],
    "src/ninide/workbench/browser/stores/sessionStore.ts": ["core:ui-state"],
    "src/ninide/workbench/browser/stores": ["core:ui-state"],
    "src/ninide/workbench/browser/lib/platform/loadingTips.ts": ["core:platform"],
    "src/ninide/workbench/browser/lib/security/commandRisk.ts": ["core:platform"],
    "src/ninide/workbench/browser/lib/files/extractText.ts": ["core:platform"],
    "src/ninide/workbench/browser/lib": ["core:lib"],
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
