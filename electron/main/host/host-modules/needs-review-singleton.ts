 























import { createNeedsReviewGate, type NeedsReviewGate } from "./needs-review-gate";

let gate: NeedsReviewGate = createNeedsReviewGate();

 
export function installNeedsReviewGate(instance: NeedsReviewGate = createNeedsReviewGate()): void {
  gate = instance;
}

 
export function getNeedsReviewGate(): NeedsReviewGate {
  return gate;
}

 




export function __resetNeedsReviewGateForTest(): void {
  gate = createNeedsReviewGate();
}
