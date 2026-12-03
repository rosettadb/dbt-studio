import { createExtensionIpc } from '../../../extensionApi/renderer';

/**
 * How the UI of this extension listens to its main half: `api.ipc`, bound
 * in `activate`, so every listener is removed when the extension is
 * switched off.
 */
export const ipc = createExtensionIpc('dbt Charts');
