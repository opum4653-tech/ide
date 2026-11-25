 


















import type { RemoteContribution } from "../_state-shape";

export function listProfileRemoteContributions(
  state: { profileRemoteContributions: Map<string, RemoteContribution> },
): RemoteContribution[] {
  return [...state.profileRemoteContributions.values()].map((contribution) => ({
    ...contribution,
    descriptors: contribution.descriptors.map((descriptor: RemoteContribution["descriptors"][number]) => ({ ...descriptor })),
  }));
}
