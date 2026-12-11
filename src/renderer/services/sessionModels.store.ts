/**
 * The model each conversation of the AI workspace runs on, when the user
 * picked one for it: the saved AI provider, one of its models, and how hard
 * the model thinks. A conversation without a choice runs on the active
 * provider with the model that provider was set up with, as every chat
 * does.
 *
 * Kept for the window and saved in localStorage, like the Ask/Code mode of
 * a conversation: the input (where it is picked) and the chat (which sends
 * it with each message) read the same value.
 */

export interface SessionModelChoice {
  /** The saved AI provider. */
  providerId: number;
  /** A model of that provider; the one it was set up with when left out. */
  model?: string;
  /** How hard the model thinks, for a model that can be told. */
  effort?: string;
}

const STORAGE_KEY = 'aiWorkspace:sessionModels';

type Choices = Record<string, SessionModelChoice>;

const listeners = new Set<() => void>();
let choices: Choices | undefined;

const isChoice = (value: unknown): value is SessionModelChoice =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as SessionModelChoice).providerId === 'number';

const load = (): Choices => {
  if (choices) return choices;
  const loaded: Choices = {};
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (parsed && typeof parsed === 'object') {
      Object.entries(parsed as Record<string, unknown>).forEach(
        ([sessionId, value]) => {
          if (isChoice(value)) loaded[sessionId] = value;
        },
      );
    }
  } catch {
    // Unreadable: start without choices.
  }
  choices = loaded;
  return loaded;
};

const save = (next: Choices) => {
  choices = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // The choice still holds until the window is closed.
  }
  listeners.forEach((listener) => listener());
};

/** The choice of a conversation; undefined when it has none. */
export const getSessionModel = (
  sessionId: number | undefined,
): SessionModelChoice | undefined =>
  sessionId === undefined ? undefined : load()[String(sessionId)];

/** Sets the choice of a conversation; `undefined` takes it away. */
export const setSessionModel = (
  sessionId: number,
  choice: SessionModelChoice | undefined,
): void => {
  const next = { ...load() };
  if (choice) next[String(sessionId)] = choice;
  else delete next[String(sessionId)];
  save(next);
};

export const subscribeToSessionModels = (
  listener: () => void,
): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** For tests: forgets what was read from localStorage. */
export const resetSessionModelsStore = (): void => {
  choices = undefined;
  listeners.clear();
};
