 






import { authStatus as authStatusImpl } from "../agent-model";
import { providerCatalog as providerCatalogImpl } from "../agent-model";

export function buildAuthFacade() {
  return {
    authStatus: async () => authStatusImpl(),
    providerCatalog: async () => providerCatalogImpl(),
  };
}
