 







import { enqueueLifecycle as enqueueLifecycleImpl } from "../lifecycle";
import { paginateHistoryEntries as paginateHistoryEntriesImpl } from "../pagination";

export const lifecycleAppendQueues = new Map<string, Promise<void>>();

export function buildLifecycleFacade() {
  return {
    enqueueLifecycle: <T>(operation: () => Promise<T>) => enqueueLifecycleImpl(operation),
    paginateHistoryEntries: (...args: Parameters<typeof paginateHistoryEntriesImpl>) =>
      paginateHistoryEntriesImpl(...args),
    publicQueueItems: <T>(_activeSession: unknown) => [] as readonly unknown[],
  };
}
