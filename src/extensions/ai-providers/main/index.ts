import type {
  ExtensionMainApi,
  ExtensionMainModule,
} from '../../../extensionApi/main';
import {
  CHATGPT_AUTH_CHANNELS,
  type StartChatGptAuthRequest,
} from '../shared/chatgptAuth';
import ChatGptAuthService from './chatgpt/chatgptAuth.service';
import { anthropicProvider } from './providers/anthropic';
import { chatGptProvider } from './providers/chatgpt';
import { geminiProvider } from './providers/gemini';
import { ollamaProvider } from './providers/ollama';
import { openAiProvider } from './providers/openai';
import {
  lmStudioProvider,
  openAiCompatibleProvider,
} from './providers/openaiCompatible';

/** The kinds of AI provider Studio ships with. */
export const builtinAiProviders = [
  openAiProvider,
  chatGptProvider,
  anthropicProvider,
  geminiProvider,
  ollamaProvider,
  lmStudioProvider,
  openAiCompatibleProvider,
];

/**
 * Main-process half of the AI Providers extension: how each kind of
 * provider is run, listed and tested, and the ChatGPT sign-in.
 */
const activate = (api: ExtensionMainApi): void => {
  builtinAiProviders.forEach((provider) => api.ai.providers.add(provider));

  // A pending ChatGPT sign-in belongs to a dialog that no longer exists.
  ChatGptAuthService.cleanupPendingLogins().catch((error) =>
    api.log.error('ChatGPT pending sign-in cleanup failed:', error),
  );

  // ChatGPT subscription sign-in (Plan 71). Tokens never cross IPC.
  api.ipc.handle(
    CHATGPT_AUTH_CHANNELS.start,
    (event, request: StartChatGptAuthRequest) =>
      ChatGptAuthService.startLogin(request, (payload) =>
        event.sender.send(CHATGPT_AUTH_CHANNELS.event, payload),
      ),
  );
  api.ipc.handle(
    CHATGPT_AUTH_CHANNELS.cancel,
    (_event, correlationId: string) =>
      ChatGptAuthService.cancelLogin(correlationId),
  );
  api.ipc.handle(
    CHATGPT_AUTH_CHANNELS.discardPending,
    (_event, loginId: string) =>
      ChatGptAuthService.discardPendingLogin(loginId),
  );
  api.ipc.handle(CHATGPT_AUTH_CHANNELS.signOut, (_event, providerId: number) =>
    ChatGptAuthService.signOut(providerId),
  );
};

const deactivate = async (): Promise<void> => {
  await ChatGptAuthService.cleanupPendingLogins();
};

export const aiProvidersMain: ExtensionMainModule = { activate, deactivate };
