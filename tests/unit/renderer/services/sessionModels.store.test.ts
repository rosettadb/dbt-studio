import {
  getSessionModel,
  resetSessionModelsStore,
  setSessionModel,
  subscribeToSessionModels,
} from '../../../../src/renderer/services/sessionModels.store';

// The model picked for each conversation of the AI workspace.

const STORAGE_KEY = 'aiWorkspace:sessionModels';

beforeEach(() => {
  localStorage.clear();
  resetSessionModelsStore();
});

describe('the model picked for a conversation', () => {
  it('is none until one is picked', () => {
    expect(getSessionModel(7)).toBeUndefined();
    expect(getSessionModel(undefined)).toBeUndefined();
  });

  it('is kept per conversation and saved for the next start of Studio', () => {
    setSessionModel(7, { providerId: 2, model: 'gpt-5', effort: 'high' });
    setSessionModel(8, { providerId: 3 });

    expect(getSessionModel(7)).toEqual({
      providerId: 2,
      model: 'gpt-5',
      effort: 'high',
    });
    expect(getSessionModel(8)).toEqual({ providerId: 3 });
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
      '7': { providerId: 2, model: 'gpt-5', effort: 'high' },
      '8': { providerId: 3 },
    });

    // Studio starts again: what was saved is read
    resetSessionModelsStore();
    expect(getSessionModel(7)).toEqual({
      providerId: 2,
      model: 'gpt-5',
      effort: 'high',
    });
  });

  it('is replaced by the next pick and taken away with undefined', () => {
    setSessionModel(7, { providerId: 2, model: 'gpt-5' });
    setSessionModel(7, { providerId: 4, model: 'claude-opus-5-5' });
    expect(getSessionModel(7)).toEqual({
      providerId: 4,
      model: 'claude-opus-5-5',
    });

    setSessionModel(7, undefined);

    expect(getSessionModel(7)).toBeUndefined();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({});
  });

  it('gives the same value until it changes (a chat reads it on every render)', () => {
    setSessionModel(7, { providerId: 2 });

    expect(getSessionModel(7)).toBe(getSessionModel(7));
  });

  it('tells who listens about every change, until they stop listening', () => {
    const listener = jest.fn();
    const stop = subscribeToSessionModels(listener);

    setSessionModel(7, { providerId: 2 });
    setSessionModel(7, undefined);
    expect(listener).toHaveBeenCalledTimes(2);

    stop();
    setSessionModel(7, { providerId: 2 });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('leaves out what was saved in a form it does not know', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        '7': { providerId: 2, model: 'gpt-5' },
        '8': { providerId: 'two' },
        '9': 'gpt-5',
        '10': null,
      }),
    );

    expect(getSessionModel(7)).toEqual({ providerId: 2, model: 'gpt-5' });
    expect(getSessionModel(8)).toBeUndefined();
    expect(getSessionModel(9)).toBeUndefined();
    expect(getSessionModel(10)).toBeUndefined();
  });

  it('starts without picks when what was saved cannot be read', () => {
    localStorage.setItem(STORAGE_KEY, '{not json');
    expect(getSessionModel(7)).toBeUndefined();

    resetSessionModelsStore();
    localStorage.setItem(STORAGE_KEY, '[1, 2]');
    expect(getSessionModel(1)).toBeUndefined();

    // And picking still works
    setSessionModel(7, { providerId: 2 });
    expect(getSessionModel(7)).toEqual({ providerId: 2 });
  });

  it('holds until the window is closed when it cannot be saved', () => {
    const setItem = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('quota');
      });
    try {
      setSessionModel(7, { providerId: 2 });
      expect(getSessionModel(7)).toEqual({ providerId: 2 });
    } finally {
      setItem.mockRestore();
    }
  });
});
