import { createExtensionIpc } from '../../../extensionApi/renderer';

/**
 * How the UI of this extension reaches its main half: `api.ipc`, bound in
 * `activate`. Every listener added through it is removed when the
 * extension is switched off.
 */
export const ipc = createExtensionIpc('Transfer');
