 









import { app } from "electron";

export interface BeforeQuitHandlerDeps {
   
  dispose: () => Promise<void>;
}

export interface BeforeQuitHandlerHandle {
   
  uninstall(): void;
}

 




export function installBeforeQuitHandler(deps: BeforeQuitHandlerDeps): BeforeQuitHandlerHandle {
  let quitting = false;
  let disposedForQuit = false;
  const handler = (event: Electron.Event): void => {
    if (disposedForQuit) return;
    if (quitting) {
      event.preventDefault();
      return;
    }
    quitting = true;
    event.preventDefault();
    void deps.dispose().finally(() => {
      disposedForQuit = true;
      app.exit(0);
    });
  };
  app.on("before-quit", handler);
  return {
    uninstall(): void {
      app.removeListener("before-quit", handler);
    },
  };
}
