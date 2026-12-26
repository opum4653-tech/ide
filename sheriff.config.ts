 


































import type { SheriffConfig } from "@softarc/sheriff-core";

export const sheriffConfig: SheriffConfig = {
   
  version: 1,

   
   
  tagging: {
     
    "src/app/platform/extensions/common/pluginSdk": ["plugin:sdk"],
    "src/app/platform/extensions/common/pluginHost": ["plugin:host"],

     
    "src/app/code/electronMain/host/agent/composition": ["microkernel:bootstrap"],
    "src/app/code/electronMain/host/agent/composition/facade": ["microkernel:facade"],
    "src/app/code/electronMain/host/agent/mainAgent/core": ["microkernel:host-modules"],
    "src/app/code/electronMain/host/agent/tools": ["microkernel:extensions"],
    "src/app/code/electronMain/host/agent/ipc": ["ipc:adapter"],
    "src/app/code/electronMain/host/ninsorAgentResources": ["microkernel:pi-resources"],
    "src/app/code/electronMain/host/ninsorAgentBridge": ["microkernel:pi-bridge"],
    "src/app/code/electronMain/host": ["microkernel:agent"],

     
    "src/app/code/electronMain/deepseek": ["dsh:residual"],

     
    "src/app/code/electronMain/ipc": ["ipc:adapter"],

     
    "src/app/workbench/contrib/conversation/src": ["ui:conversation"],
    "src/app/workbench/contrib/workbench/src": ["ui:workbench"],
    "src/app/workbench/contrib/experts/src": ["ui:experts"],
    "src/app/workbench/contrib/settings/src": ["ui:settings"],
    "src/app/workbench/contrib/sidebar/src": ["ui:sidebar"],
    "src/app/workbench/contrib/email/src": ["ui:email"],
    "src/app/workbench/contrib/runtime/src": ["ui:runtime"],

    "src/app/workbench/browser/lib/agent/ninsorAgentClient.ts": ["core:agent-rpc"],
    "src/app/workbench/browser/lib/agent/ninsorAgentSessionEvents.ts": ["core:agent-rpc"],
    "src/app/workbench/browser/lib/agent": ["core:agent"],
    "src/app/workbench/browser/stores/sessionStore.ts": ["core:ui-state"],
    "src/app/workbench/browser/stores": ["core:ui-state"],
    "src/app/workbench/browser/lib/platform/loadingTips.ts": ["core:platform"],
    "src/app/workbench/browser/lib/security/commandRisk.ts": ["core:platform"],
    "src/app/workbench/browser/lib/files/extractText.ts": ["core:platform"],
    "src/app/workbench/browser/lib": ["core:lib"],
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
