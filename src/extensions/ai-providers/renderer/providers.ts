import type { AiProviderUi } from '../../../extensionApi/renderer';
import { aiProviderImages } from '../../../extensionApi/studio/aiProviderImages';
import { CHATGPT_PROVIDER_TYPE } from '../shared/chatgptAuth';
import { ChatGptCardActions } from './chatgpt/ChatGptCardActions';
import { ChatGptFormSection } from './chatgpt/ChatGptFormSection';
import { chatGptErrors } from './chatgpt/chatgptErrors';
import { LmStudioInfo, OllamaInfo, OpenAiCompatibleInfo } from './providerInfo';

const openAi: AiProviderUi = {
  type: 'openai',
  label: 'OpenAI',
  order: 100,
  icon: aiProviderImages.openai,
  apiKey: {
    required: true,
    label: 'OpenAI API Key',
    placeholder: 'sk-...',
  },
  testRequirement: 'Enter OpenAI API key to test',
};

/** A ChatGPT sign-in (Plan 71): no key, the sign-in is its own part. */
const chatGpt: AiProviderUi = {
  type: CHATGPT_PROVIDER_TYPE,
  label: 'ChatGPT (subscription)',
  menuLabel: 'ChatGPT (subscription) · Experimental',
  order: 200,
  icon: aiProviderImages[CHATGPT_PROVIDER_TYPE],
  defaultName: 'ChatGPT',
  testRequirement: 'Sign in with ChatGPT to test',
  FormSection: ChatGptFormSection,
  card: {
    detail: (config) =>
      config.signedOut === true
        ? 'Signed out'
        : config.accountEmail || 'ChatGPT account',
    // A signed-out ChatGPT provider can't run anything, so it can't be made
    // active until the user signs in. Deactivating stays allowed.
    activationBlocked: (config) =>
      config.signedOut === true ? 'Sign in to activate' : null,
    Actions: ChatGptCardActions,
  },
  errors: chatGptErrors,
};

const anthropic: AiProviderUi = {
  type: 'anthropic',
  label: 'Anthropic Claude',
  order: 300,
  icon: aiProviderImages.anthropic,
  apiKey: {
    required: true,
    label: 'Anthropic API Key',
    placeholder: 'sk-ant-...',
  },
  testRequirement: 'Enter Anthropic API key to test',
};

const gemini: AiProviderUi = {
  type: 'gemini',
  label: 'Google Gemini',
  order: 400,
  icon: aiProviderImages.gemini,
  // The Google logo keeps its colours in dark mode.
  monochromeIcon: false,
  apiKey: {
    required: true,
    label: 'Google AI API Key',
    placeholder: 'AI...',
  },
  testRequirement: 'Enter Google AI API key to test',
};

const ollama: AiProviderUi = {
  type: 'ollama',
  label: 'Ollama',
  order: 500,
  icon: aiProviderImages.ollama,
  apiKey: {
    required: false,
    label: 'Ollama API Key or Bearer Token',
    placeholder: 'Optional for self-hosted, required for ollama.com',
    helperText: 'Optional for self-hosted Ollama, required for ollama.com',
  },
  baseUrl: {
    placeholder: 'http://localhost:11434',
    helperText: 'Local, self-hosted, or hosted Ollama API URL',
  },
  testRequirement: 'Blank URL uses local Ollama',
  Info: OllamaInfo,
};

const lmStudio: AiProviderUi = {
  type: 'lmstudio',
  label: 'LM Studio',
  order: 600,
  icon: aiProviderImages.lmstudio,
  // The LM Studio logo keeps its colours in dark mode.
  monochromeIcon: false,
  apiKey: {
    required: false,
    label: 'API Key (optional)',
    placeholder: 'Required only for cloud-hosted LM Studio endpoints',
  },
  baseUrl: {
    placeholder: 'http://localhost:1234/v1',
    helperText:
      'Local LM Studio server URL. Change only if using a non-default port or a cloud-hosted deployment.',
  },
  testRequirement: 'Blank URL uses local LM Studio (port 1234)',
  Info: LmStudioInfo,
};

const openAiCompatible: AiProviderUi = {
  type: 'openai-compatible',
  label: 'OpenAI Compatible',
  order: 700,
  icon: aiProviderImages['openai-compatible'],
  apiKey: {
    required: false,
    label: 'API Key (optional)',
    placeholder: 'Bearer token or API key if the server requires auth',
  },
  baseUrl: {
    placeholder: 'https://api.your-provider.com/v1',
    helperText:
      'Base URL of any OpenAI-compatible server (LLM inference, local proxies, etc.)',
  },
  testRequirement: 'Enter Base URL to test',
  Info: OpenAiCompatibleInfo,
};

/** How the kinds of AI provider Studio ships with show in the UI. */
export const builtinAiProviderUis: AiProviderUi[] = [
  openAi,
  chatGpt,
  anthropic,
  gemini,
  ollama,
  lmStudio,
  openAiCompatible,
];
