import type {
  ExtensionMainApi,
  ExtensionMainModule,
} from '../../../extensionApi/main';
import type { CreateHubProjectRequest } from '../shared/hubTypes';
import { getHubProduct } from './hubCatalog';
import { createProjectFromHub } from './hubProjects';

/**
 * Main half of the Rosetta Hub extension: reads the product that was picked
 * on the Hub's website and creates a project from it.
 */
const activate = (api: ExtensionMainApi): void => {
  api.ipc.handle('hub:product', (_event, id: string) => getHubProduct(id));
  api.ipc.handle(
    'hub:create-project',
    (_event, request: CreateHubProjectRequest) => createProjectFromHub(request),
  );
};

export const hubMain: ExtensionMainModule = { activate };
