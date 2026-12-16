import {
  CHATGPT_AUTH_CHANNELS,
  type ChatGptAuthEventPayload,
  type StartChatGptAuthRequest,
  type StartChatGptAuthResult,
} from '../../shared/chatgptAuth';
import { ipc } from '../ipc';

/**
 * ChatGPT subscription sign-in (Plan 71), as the UI reaches it. Tokens
 * never reach the window: `start` returns only the login ID and the account
 * summary.
 */
export const chatGptAuthService = {
  start: (request: StartChatGptAuthRequest): Promise<StartChatGptAuthResult> =>
    ipc.invoke(CHATGPT_AUTH_CHANNELS.start, request),

  cancel: (correlationId: string): Promise<void> =>
    ipc.invoke(CHATGPT_AUTH_CHANNELS.cancel, correlationId),

  discardPendingLogin: (loginId: string): Promise<void> =>
    ipc.invoke(CHATGPT_AUTH_CHANNELS.discardPending, loginId),

  signOut: (providerId: number): Promise<void> =>
    ipc.invoke(CHATGPT_AUTH_CHANNELS.signOut, providerId),

  /** Returns the unsubscribe function (FE-03). */
  onEvent: (
    listener: (payload: ChatGptAuthEventPayload) => void,
  ): (() => void) => ipc.on(CHATGPT_AUTH_CHANNELS.event, listener),
};
