/**
 * Manifest of the AI Providers extension: the kinds of AI provider Studio
 * ships with (OpenAI, a ChatGPT sign-in, Anthropic, Gemini, Ollama, LM
 * Studio and any OpenAI-compatible server). Ships inside Studio and is
 * always on.
 */
export const aiProvidersManifest = {
  name: 'ai-providers',
  publisher: 'rosetta',
  displayName: 'AI Providers',
  description:
    'OpenAI, ChatGPT sign-in, Anthropic, Gemini, Ollama, LM Studio and OpenAI-compatible servers for the AI assistant.',
  version: '1.0.0',
  engines: { rosettaStudio: '*' },
  main: 'main/index',
  renderer: 'renderer/index',
};
