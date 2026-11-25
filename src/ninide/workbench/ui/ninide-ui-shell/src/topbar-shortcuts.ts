 






export const TOPBAR_ACTION_SHORTCUTS = {
   
  exportMarkdown: "mod+shift+e",
   
  togglePin: "mod+shift+p",
   
  archive: "mod+shift+a",
   



  shortcutsHelp: "?",
   




  draft: "mod+shift+d",
} as const;

export type TopbarActionShortcut = keyof typeof TOPBAR_ACTION_SHORTCUTS;
