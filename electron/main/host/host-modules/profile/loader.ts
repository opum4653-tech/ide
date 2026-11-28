 












import { app } from "electron";
import { HarnessPluginLoader } from "@ninide/plugin-host";

export class ElectronHarnessPluginLoader extends HarnessPluginLoader {
  override exit(): void {
    try {
      app.relaunch();
      app.exit(0);
    } catch (error) {
      console.error("[ninide] failed to relaunch electron app:", error);
    }
  }
}