import { createExtensionIpc } from '../../../extensionApi/renderer';

/** How the Hub's UI reaches its main half; bound in `activate`. */
export const ipc = createExtensionIpc('Rosetta Hub');
