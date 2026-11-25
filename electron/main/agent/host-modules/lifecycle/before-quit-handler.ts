 




















import { app } from "electron";

let installed = false;
let disposeImpl: () => Promise<void> = async () => undefined;
let quitting = false;
let disposedForQuit = false;

export function installBeforeQuitHandler(deps: { dispose: () => Promise<void> }): void {
  if (installed) return;
  installed = true;
  if (deps.dispose) disposeImpl = deps.dispose;
  app.on("before-quit", (event) => {
    if (disposedForQuit) return;
    if (quitting) {
      event.preventDefault();
      return;
    }
    quitting = true;
    event.preventDefault();
    void disposeImpl().finally(() => {
      disposedForQuit = true;
      app.exit(0);
    });
  });
}

 
export function __resetBeforeQuitHandlerForTest(): void {
  installed = false;
  disposeImpl = async () => undefined;
  quitting = false;
  disposedForQuit = false;
}
