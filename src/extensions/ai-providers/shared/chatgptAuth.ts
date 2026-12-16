/**
 * ChatGPT subscription sign-in (Plan 71): what the two halves of the
 * extension say to each other. Tokens never cross IPC; the UI half only
 * sees lifecycle events and the signed-in account summary.
 */

/** The `type` of the provider rows of a ChatGPT sign-in. */
export const CHATGPT_PROVIDER_TYPE = 'openai-codex';

/** The channels the main half answers, and the one it sends events on. */
export const CHATGPT_AUTH_CHANNELS = {
  start: 'ai:chatgpt-auth:start',
  cancel: 'ai:chatgpt-auth:cancel',
  discardPending: 'ai:chatgpt-auth:discard-pending',
  signOut: 'ai:chatgpt-auth:sign-out',
  event: 'ai:chatgpt-auth:event',
} as const;

export type ChatGptAuthStatus =
  | 'started'
  | 'waiting_for_browser'
  | 'completed'
  | 'cancelled'
  | 'failed';

export type ChatGptAuthEventPayload = {
  correlationId: string;
  status: ChatGptAuthStatus;
  error?: string;
};

export type StartChatGptAuthRequest = {
  correlationId: string;
};

export type StartChatGptAuthResult =
  | {
      ok: true;
      loginId: string;
      email: string | null;
      planType: string | null;
    }
  | { ok: false; message: string };
