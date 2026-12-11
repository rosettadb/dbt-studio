import { act, renderHook } from '@testing-library/react';
import {
  providerModelOf,
  useSessionModel,
} from '../../../../src/renderer/hooks/useSessionModel';
import {
  resetSessionModelsStore,
  setSessionModel,
} from '../../../../src/renderer/services/sessionModels.store';
import type { AIProvider } from '../../../../src/renderer/controllers/aiProviders.controller';

// The model one conversation of the AI workspace runs on: what was picked
// for it, or the active provider of Studio.

let mockProviders: AIProvider[] | undefined;
let mockActiveProvider: AIProvider | null | undefined;
jest.mock('../../../../src/renderer/controllers/aiProviders.controller', () => ({
  useGetAIProviders: () => ({ data: mockProviders }),
  useGetActiveAIProvider: () => ({ data: mockActiveProvider }),
}));

const provider = (
  id: number,
  name: string,
  type: string,
  config: unknown,
  isActive = false,
): AIProvider => ({
  id,
  name,
  type,
  config: typeof config === 'string' ? config : JSON.stringify(config),
  isActive,
});

const openai = provider(1, 'Work OpenAI', 'openai', { model: 'gpt-5' }, true);
const anthropic = provider(2, 'Claude', 'anthropic', {
  model: 'claude-opus-5-5',
});

beforeEach(() => {
  localStorage.clear();
  resetSessionModelsStore();
  mockProviders = [openai, anthropic];
  mockActiveProvider = openai;
});

describe('providerModelOf', () => {
  it('is the model the provider was set up with', () => {
    expect(providerModelOf(openai)).toBe('gpt-5');
    expect(
      providerModelOf(provider(3, 'Local', 'ollama', { modelId: 'llama3' })),
    ).toBe('llama3');
    // Already read into an object
    expect(
      providerModelOf({ ...openai, config: { model: 'gpt-5-mini' } as any }),
    ).toBe('gpt-5-mini');
  });

  it('is empty when the provider names none', () => {
    expect(providerModelOf(undefined)).toBe('');
    expect(providerModelOf(null)).toBe('');
    expect(providerModelOf(provider(3, 'Bare', 'openai', {}))).toBe('');
    expect(providerModelOf(provider(3, 'Odd', 'openai', { model: 5 }))).toBe(
      '',
    );
    expect(providerModelOf(provider(3, 'Broken', 'openai', '{not json'))).toBe(
      '',
    );
    expect(providerModelOf({ ...openai, config: '' })).toBe('');
  });
});

describe('useSessionModel', () => {
  it('runs on the active provider, as that was set up, when nothing was picked', () => {
    const { result } = renderHook(() => useSessionModel(7));

    expect(result.current).toMatchObject({
      provider: openai,
      model: 'gpt-5',
      effort: undefined,
      isDefault: true,
    });
    // Nothing more is sent with a run: the run is as it always was
    expect(result.current.run).toEqual({});
  });

  it('has no provider when Studio has none', () => {
    mockProviders = undefined;
    mockActiveProvider = null;
    const { result } = renderHook(() => useSessionModel(7));

    expect(result.current).toMatchObject({
      provider: null,
      model: '',
      isDefault: true,
      run: {},
    });
  });

  it('runs on what was picked for the conversation, and sends it with each run', () => {
    setSessionModel(7, {
      providerId: 2,
      model: 'claude-sonnet-5-5',
      effort: 'low',
    });
    const { result } = renderHook(() => useSessionModel(7));

    expect(result.current).toMatchObject({
      provider: anthropic,
      model: 'claude-sonnet-5-5',
      effort: 'low',
      isDefault: false,
      run: {
        providerId: 2,
        requestedModel: 'claude-sonnet-5-5',
        effort: 'low',
      },
    });
  });

  it('uses the model the picked provider was set up with when only the provider was picked', () => {
    setSessionModel(7, { providerId: 2 });
    const { result } = renderHook(() => useSessionModel(7));

    expect(result.current.model).toBe('claude-opus-5-5');
    expect(result.current.run).toEqual({
      providerId: 2,
      requestedModel: undefined,
      effort: undefined,
    });
  });

  it('goes back to the active provider when the picked provider was deleted', () => {
    setSessionModel(7, { providerId: 99, model: 'gone', effort: 'high' });
    const { result } = renderHook(() => useSessionModel(7));

    expect(result.current).toMatchObject({
      provider: openai,
      model: 'gpt-5',
      effort: undefined,
      isDefault: true,
      run: {},
    });
  });

  it('keeps the pick of each conversation apart', () => {
    setSessionModel(7, { providerId: 2, model: 'claude-sonnet-5-5' });
    const { result, rerender } = renderHook(
      ({ sessionId }: { sessionId: number | undefined }) =>
        useSessionModel(sessionId),
      { initialProps: { sessionId: 7 as number | undefined } },
    );
    expect(result.current.isDefault).toBe(false);

    rerender({ sessionId: 8 });
    expect(result.current).toMatchObject({ provider: openai, isDefault: true });

    rerender({ sessionId: undefined });
    expect(result.current).toMatchObject({ provider: openai, isDefault: true });
  });

  it('picks a model for the conversation, seen at once by everything that shows it', () => {
    const input = renderHook(() => useSessionModel(7));
    const chat = renderHook(() => useSessionModel(7));
    const other = renderHook(() => useSessionModel(8));

    act(() =>
      input.result.current.setChoice({ providerId: 2, model: 'claude-opus-5-5' }),
    );

    expect(chat.result.current.run).toEqual({
      providerId: 2,
      requestedModel: 'claude-opus-5-5',
      effort: undefined,
    });
    expect(other.result.current.isDefault).toBe(true);

    // Back to the active provider
    act(() => input.result.current.setChoice(undefined));
    expect(chat.result.current).toMatchObject({ isDefault: true, run: {} });
  });

  it('picks nothing for a chat without a conversation', () => {
    const { result } = renderHook(() => useSessionModel(undefined));

    act(() => result.current.setChoice({ providerId: 2 }));

    expect(result.current.isDefault).toBe(true);
    expect(localStorage.getItem('aiWorkspace:sessionModels')).toBeNull();
  });
});
