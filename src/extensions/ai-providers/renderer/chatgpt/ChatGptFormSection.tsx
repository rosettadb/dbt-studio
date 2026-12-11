import React from 'react';
import type {
  AiProviderFormSectionProps,
  AiProviderFormState,
} from '../../../../extensionApi/renderer';
import { CHATGPT_MODELS } from '../../shared/chatgptModels';
import { ChatGptSignInGate } from './ChatGptSignInGate';
import { ChatGptSignInSection } from './ChatGptSignInSection';
import { useChatGptSignIn } from './useChatGptSignIn';

/**
 * The ChatGPT part of the Add/Edit AI Provider dialog (Plan 71): the
 * sign-in that replaces the API key. It tells the dialog whether the
 * provider can be saved, what goes into its settings, and what Test
 * Connection sends. There is no key: the main process moves the pending
 * sign-in to the provider when it is saved.
 */
export const ChatGptFormSection: React.FC<AiProviderFormSectionProps> = ({
  selected,
  provider,
  savedConfig,
  disabled,
  onChange,
}) => {
  const { status, error, login, start, cancel, reset } = useChatGptSignIn();
  const isEdit = Boolean(provider);
  const signedOut = isEdit && savedConfig.signedOut === true;

  // Closing the dialog also cancels a running sign-in and deletes a sign-in
  // that was never saved as a provider (Plan 71, L2).
  React.useEffect(() => reset, [reset]);

  const state = React.useMemo<AiProviderFormState>(() => {
    let config: Record<string, unknown> = {};
    if (login) {
      config = {
        pendingLoginId: login.loginId,
        accountEmail: login.email,
        planType: login.planType,
      };
    } else if (isEdit) {
      config = {
        accountEmail: savedConfig.accountEmail ?? null,
        planType: savedConfig.planType ?? null,
        ...(savedConfig.signedOut ? { signedOut: true } : {}),
      };
    }
    return {
      // A new provider, or one that was signed out, needs a sign-in first.
      ready: Boolean(login) || (isEdit && !signedOut),
      config,
      credentials: login ? { pendingLoginId: login.loginId } : undefined,
      // ChatGPT has no models API: offer the fixed list once signed in.
      models: login ? CHATGPT_MODELS : undefined,
    };
  }, [login, isEdit, signedOut, savedConfig]);

  React.useEffect(() => {
    onChange(state);
  }, [state, onChange]);

  return (
    <>
      {selected && (
        <ChatGptSignInSection
          status={status}
          error={error}
          login={login}
          signedOut={signedOut}
          savedEmail={isEdit ? savedConfig.accountEmail : null}
          disabled={disabled}
          onSignIn={start}
        />
      )}
      <ChatGptSignInGate status={status} onCancel={cancel} />
    </>
  );
};
