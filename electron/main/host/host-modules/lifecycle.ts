 
















let lifecycleTail: Promise<void> = Promise.resolve();
let initialisationPromise: Promise<void> | null = null;

 








export function enqueueLifecycle<T>(operation: () => Promise<T>): Promise<T> {
  const run = lifecycleTail.then(operation, operation);
  lifecycleTail = run.then(() => undefined, () => undefined);
  return run;
}

export function getInitialisationPromise(): Promise<void> | null {
  return initialisationPromise;
}

export function setInitialisationPromise(promise: Promise<void> | null): void {
  initialisationPromise = promise;
}
