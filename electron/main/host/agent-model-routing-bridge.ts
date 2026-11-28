import { callModelRoute, type HostProcess, type ModelRouteRequest, type ModelRouteResult } from "@ninide/host-runtime";

let host: HostProcess | null = null;

export function attachHostCoreModelRouter(nextHost: HostProcess | null): void {
  host = nextHost;
}

export function routeAutoModel(request: ModelRouteRequest): Promise<ModelRouteResult> {
  if (!host) {
    throw new Error("Auto model routing is unavailable because Rust host-core is not connected");
  }
  return callModelRoute(host, request);
}
