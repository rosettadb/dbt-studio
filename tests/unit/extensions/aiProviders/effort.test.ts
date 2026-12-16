import {
  anthropicEffort,
  geminiEffort,
  openAiEffort,
} from '../../../../src/extensions/ai-providers/main/providers/effort';

// Which models can be told how hard to think, and how the AI SDK is told.

describe('effort of OpenAI models', () => {
  it('offers low, medium and high for the reasoning models', () => {
    [
      'o1',
      'o3',
      'o3-mini',
      'o4-mini',
      'gpt-5',
      'gpt-5-mini',
      'gpt-5.1',
    ].forEach((model) =>
      expect(openAiEffort.levelsOf(model)).toEqual(['low', 'medium', 'high']),
    );
  });

  it('offers none for models that take no effort or only one', () => {
    [
      'gpt-4o',
      'gpt-4.1',
      'gpt-5-chat-latest',
      'o1-mini',
      'o1-preview',
      'o3-pro',
      'gpt-5-pro',
      'gpt-5-pro-2025-10-06',
      'gpt-6-large',
    ].forEach((model) => expect(openAiEffort.levelsOf(model)).toEqual([]));
  });

  it('is sent as the reasoning effort', () => {
    expect(openAiEffort.providerOptions('gpt-5', 'high')).toEqual({
      openai: { reasoningEffort: 'high' },
    });
  });
});

describe('effort of Claude models', () => {
  it('offers low to max from 4.6 on', () => {
    [
      'claude-sonnet-4-6',
      'claude-opus-4-6',
      'claude-opus-4-7',
      'claude-opus-5',
      'claude-haiku-5-5',
      'claude-fable-5-2',
    ].forEach((model) =>
      expect(anthropicEffort.levelsOf(model)).toEqual([
        'low',
        'medium',
        'high',
        'max',
      ]),
    );
  });

  it('offers low to high for Opus 4.5 only among the 4.5 models', () => {
    expect(anthropicEffort.levelsOf('claude-opus-4-5')).toEqual([
      'low',
      'medium',
      'high',
    ]);
    expect(anthropicEffort.levelsOf('claude-opus-4-5-20251101')).toEqual([
      'low',
      'medium',
      'high',
    ]);
    expect(anthropicEffort.levelsOf('claude-sonnet-4-5')).toEqual([]);
    expect(anthropicEffort.levelsOf('claude-haiku-4-5')).toEqual([]);
  });

  it('offers none for older models and takes a snapshot date for no minor version', () => {
    [
      'claude-opus-4-20250514',
      'claude-sonnet-4-20250514',
      'claude-opus-4-1',
      'claude-3-5-sonnet-20241022',
      'not-a-claude-model',
    ].forEach((model) => expect(anthropicEffort.levelsOf(model)).toEqual([]));
  });

  it('is sent as the effort', () => {
    expect(anthropicEffort.providerOptions('claude-opus-4-6', 'max')).toEqual({
      anthropic: { effort: 'max' },
    });
  });
});

describe('effort of Gemini models', () => {
  it('offers thinking levels for the Gemini 3 models, by model', () => {
    expect(geminiEffort.levelsOf('gemini-3-flash-preview')).toEqual([
      'minimal',
      'low',
      'medium',
      'high',
    ]);
    expect(geminiEffort.levelsOf('gemini-3.1-pro-preview')).toEqual([
      'low',
      'medium',
      'high',
    ]);
    expect(geminiEffort.levelsOf('gemini-3-pro-preview')).toEqual([
      'low',
      'high',
    ]);
  });

  it('offers none for Gemini 2.5 and older', () => {
    ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-1.5-pro'].forEach((model) =>
      expect(geminiEffort.levelsOf(model)).toEqual([]),
    );
  });

  it('is sent as the thinking level', () => {
    expect(geminiEffort.providerOptions('gemini-3-pro-preview', 'low')).toEqual(
      { google: { thinkingConfig: { thinkingLevel: 'low' } } },
    );
  });
});
