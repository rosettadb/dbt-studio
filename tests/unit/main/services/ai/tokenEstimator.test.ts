import { getContextWindow } from '../../../../../src/main/services/ai/tokenEstimator';
import { registerAiProvider } from '../../../../../src/main/services/ai/providers/aiProviders';

// A provider with its own limits for the models it builds, like a ChatGPT
// sign-in: `sdkProvider` is the `provider` of the AI SDK model.
const OWN_LIMIT = 272_000;
const withOwnLimits = () =>
  registerAiProvider({
    type: 'acme-signin',
    createModel: () => {
      throw new Error('not under test');
    },
    defaultModel: () => 'acme-1',
    listModels: async () => [],
    prepareTest: async () => ({ error: 'not under test' }),
    contextWindowOf: (modelId, sdkProvider) => {
      if (sdkProvider !== 'acme') return undefined;
      return modelId === 'acme-small' ? 8_000 : OWN_LIMIT;
    },
  });

describe('getContextWindow', () => {
  let unregister: () => void;
  beforeEach(() => {
    unregister = withOwnLimits();
  });
  afterEach(() => unregister());

  it("applies a provider's own caps only to the models it built", () => {
    expect(getContextWindow('gpt-5.4', 'acme')).toBe(OWN_LIMIT);
    expect(getContextWindow('unknown-model', 'acme')).toBe(OWN_LIMIT);
    // The model id reaches the provider in lower case.
    expect(getContextWindow('ACME-Small', 'acme')).toBe(8_000);
  });

  it("keeps API-key context windows after a lookup of a provider's own", () => {
    getContextWindow('gpt-5.4', 'acme');
    expect(getContextWindow('gpt-5.4', 'openai.responses')).toBe(1_000_000);
  });

  it("uses Studio's table again once the provider is gone", () => {
    unregister();
    expect(getContextWindow('gpt-5.4', 'acme')).toBe(1_000_000);
  });
});
