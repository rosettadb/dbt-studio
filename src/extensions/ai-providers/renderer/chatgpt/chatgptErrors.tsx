import React from 'react';
import type { AiProviderErrorKind } from '../../../../extensionApi/renderer';
import { ChatGptFallbackAction } from './ChatGptFallbackAction';

// Plan 71, D7: offer another provider; never retry automatically.
const SwitchProvider: React.FC<{ onDone?: () => void }> = ({ onDone }) => (
  <ChatGptFallbackAction onSwitched={onDone} />
);

/**
 * The two errors of a ChatGPT sign-in the chat words itself (Plan 71).
 * Their texts also contain words Studio's general "authentication" and
 * "rate limit" checks match, which is why a provider's own errors are read
 * first.
 */
export const chatGptErrors: AiProviderErrorKind[] = [
  {
    id: 'chatgptUsageLimit',
    severity: 'warning',
    Action: SwitchProvider,
    parse: (raw) => {
      if (
        !raw.includes('ChatGptUsageLimitError') &&
        !raw.toLowerCase().includes('chatgpt plan limit is reached')
      ) {
        return null;
      }
      const message = raw.match(
        /Your ChatGPT plan limit is reached\.(?: It resets at [^".\\]+\.)?/,
      );
      return {
        title: 'ChatGPT Plan Limit Reached',
        body: `${message?.[0] ?? 'Your ChatGPT plan limit is reached.'} Switch to an API key provider to keep working now.`,
        statusCode: 429,
      };
    },
  },
  {
    id: 'chatgptSignedOut',
    severity: 'warning',
    Action: SwitchProvider,
    parse: (raw) =>
      raw.toLowerCase().includes('sign in to chatgpt again')
        ? {
            title: 'Signed Out of ChatGPT',
            body: 'Sign in to ChatGPT again in Settings → AI Settings → Providers, or switch to another provider.',
            statusCode: 401,
          }
        : null,
  },
];
