 







import {
  capturePiProfileSnapshot as capturePiProfileSnapshotImpl,
  restorePiProfileSnapshot as restorePiProfileSnapshotImpl,
} from "../profile/snapshot";
import type { PiProfileSnapshot } from "../profile/snapshot";

export type { PiProfileSnapshot };

export function buildSnapshotFacade() {
  return {
    capturePiProfileSnapshot: (...args: Parameters<typeof capturePiProfileSnapshotImpl>) =>
      capturePiProfileSnapshotImpl(...args),
    restorePiProfileSnapshot: (...args: Parameters<typeof restorePiProfileSnapshotImpl>) =>
      restorePiProfileSnapshotImpl(...args),
  };
}
