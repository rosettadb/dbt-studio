import {
  aiProviderUnavailableMessage,
  findAiProvider,
  listAiProviders,
  parseAiProviderConfig,
  registerAiProvider,
  requireAiProvider,
  type AiProviderDefinition,
} from '../../../../../../src/main/services/ai/providers/aiProviders';

const provider = (type: string): AiProviderDefinition => ({
  type,
  createModel: () => {
    throw new Error('not under test');
  },
  defaultModel: () => `${type}-1`,
  listModels: async () => [],
  prepareTest: async () => ({ error: 'not under test' }),
});

describe('the registry of AI providers', () => {
  it('finds a provider by its type while it is registered, in the order added', () => {
    const acme = provider('acme');
    const other = provider('other');
    const removeAcme = registerAiProvider(acme);
    const removeOther = registerAiProvider(other);

    expect(findAiProvider('acme')).toBe(acme);
    expect(requireAiProvider('other')).toBe(other);
    expect(listAiProviders()).toEqual([acme, other]);

    removeAcme();
    expect(findAiProvider('acme')).toBeUndefined();
    expect(listAiProviders()).toEqual([other]);
    removeOther();
    expect(listAiProviders()).toEqual([]);
  });

  it('refuses a type that is already there, and leaves the first one in place', () => {
    const first = provider('acme');
    const remove = registerAiProvider(first);

    expect(() => registerAiProvider(provider('acme'))).toThrow(
      'There already is an AI provider "acme"',
    );
    expect(findAiProvider('acme')).toBe(first);

    remove();
  });

  it('does not take out a later provider of the same type with an old remover', () => {
    const removeFirst = registerAiProvider(provider('acme'));
    removeFirst();
    const second = provider('acme');
    const removeSecond = registerAiProvider(second);

    // Called again after its provider is long gone.
    removeFirst();
    expect(findAiProvider('acme')).toBe(second);

    removeSecond();
  });

  it('says that the extension is switched off when a type has no provider', () => {
    expect(aiProviderUnavailableMessage('acme')).toBe(
      'The AI provider acme is not available: its extension is switched off.',
    );
    expect(() => requireAiProvider('acme')).toThrow(
      'The AI provider acme is not available: its extension is switched off.',
    );
  });

  it('reads the saved settings of a row, as text or as an object', () => {
    expect(parseAiProviderConfig('{"model":"m"}')).toEqual({ model: 'm' });
    expect(parseAiProviderConfig({ model: 'm' })).toEqual({ model: 'm' });
    expect(parseAiProviderConfig(null)).toEqual({});
    expect(parseAiProviderConfig(undefined)).toEqual({});
  });
});
