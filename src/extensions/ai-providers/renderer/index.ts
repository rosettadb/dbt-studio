import type {
  ExtensionRendererApi,
  ExtensionRendererModule,
} from '../../../extensionApi/renderer';
import { ipc } from './ipc';
import { builtinAiProviderUis } from './providers';

/**
 * UI half of the AI Providers extension: how each kind of provider shows in
 * the Add/Edit dialog, on its card and in the chat, and the ChatGPT
 * sign-in.
 */
const activate = (api: ExtensionRendererApi): void => {
  // The ChatGPT sign-in reaches the main half through `api.ipc`.
  ipc.bind(api.ipc);

  builtinAiProviderUis.forEach((provider) => api.ai.providers.add(provider));
};

export const aiProvidersRenderer: ExtensionRendererModule = { activate };
