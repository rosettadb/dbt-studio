import { useCallback, useEffect, useRef, useState } from 'react';
import {
  useMutation,
  useQueryClient,
  type UseMutationOptions,
  type UseMutationResult,
} from 'react-query';
import { QUERY_KEYS } from '../../../../extensionApi/studio/queryKeys';
import type { CustomError } from '../../../../extensionApi/studio/types';
import type { ChatGptAuthStatus } from '../../shared/chatgptAuth';
import { chatGptAuthService } from './chatgptAuth.service';

// ChatGPT subscription sign-in (Plan 71)

export type ChatGptSignInStatus = 'idle' | ChatGptAuthStatus;

export type ChatGptLogin = {
  loginId: string;
  email: string | null;
  planType: string | null;
};

/**
 * Owns the ChatGPT browser sign-in for the Add/Edit AI Provider dialog:
 * the lifecycle-event subscription (FE-03), the active correlation ID, and
 * the pending login. The pending login is discarded by `reset()`, which the
 * sign-in part of the dialog calls when the dialog closes. After Create
 * Provider the main process has already moved the credential, so discarding
 * is a harmless no-op.
 */
export const useChatGptSignIn = () => {
  const [status, setStatus] = useState<ChatGptSignInStatus>('idle');
  const [error, setError] = useState<string | undefined>();
  const [login, setLogin] = useState<ChatGptLogin | null>(null);
  const activeIdRef = useRef<string | null>(null);
  const loginIdRef = useRef<string | null>(null);

  useEffect(() => {
    const unsubscribe = chatGptAuthService.onEvent((payload) => {
      if (payload.correlationId !== activeIdRef.current) return;
      setStatus(payload.status);
      if (payload.error) setError(payload.error);
    });
    return () => {
      unsubscribe();
      if (activeIdRef.current) {
        chatGptAuthService.cancel(activeIdRef.current).catch(() => {});
        activeIdRef.current = null;
      }
    };
  }, []);

  const discardPending = useCallback(() => {
    const loginId = loginIdRef.current;
    loginIdRef.current = null;
    setLogin(null);
    if (loginId) {
      chatGptAuthService.discardPendingLogin(loginId).catch(() => {});
    }
  }, []);

  const start = useCallback(async () => {
    discardPending();
    const correlationId = crypto.randomUUID();
    activeIdRef.current = correlationId;
    setError(undefined);
    setStatus('started');
    try {
      const result = await chatGptAuthService.start({
        correlationId,
      });
      if (activeIdRef.current !== correlationId) {
        // Cancelled or replaced while the sign-in finished: drop its tokens.
        if (result.ok) {
          chatGptAuthService
            .discardPendingLogin(result.loginId)
            .catch(() => {});
        }
        return;
      }
      if (result.ok) {
        loginIdRef.current = result.loginId;
        setLogin({
          loginId: result.loginId,
          email: result.email,
          planType: result.planType,
        });
        setStatus('completed');
      } else {
        setError(result.message);
        setStatus((current) =>
          current === 'cancelled' ? 'cancelled' : 'failed',
        );
      }
    } catch (e) {
      if (activeIdRef.current !== correlationId) return;
      setError((e as Error)?.message || 'ChatGPT sign-in failed.');
      setStatus('failed');
    } finally {
      if (activeIdRef.current === correlationId) activeIdRef.current = null;
    }
  }, [discardPending]);

  const cancel = useCallback(() => {
    const correlationId = activeIdRef.current;
    activeIdRef.current = null;
    if (correlationId) {
      chatGptAuthService.cancel(correlationId).catch(() => {});
    }
    setStatus('cancelled');
    setError('Sign-in cancelled.');
  }, []);

  const reset = useCallback(() => {
    if (activeIdRef.current) {
      chatGptAuthService.cancel(activeIdRef.current).catch(() => {});
      activeIdRef.current = null;
    }
    discardPending();
    setStatus('idle');
    setError(undefined);
  }, [discardPending]);

  return { status, error, login, start, cancel, reset };
};

export const useSignOutChatGpt = (
  customOptions?: UseMutationOptions<void, CustomError, number>,
): UseMutationResult<void, CustomError, number> => {
  const { onSuccess: onCustomSuccess, onError: onCustomError } =
    customOptions || {};
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (providerId: number) => chatGptAuthService.signOut(providerId),
    onSuccess: async (...args) => {
      await queryClient.invalidateQueries([QUERY_KEYS.GET_AI_PROVIDERS]);
      await queryClient.invalidateQueries([QUERY_KEYS.GET_ACTIVE_AI_PROVIDER]);
      onCustomSuccess?.(...args);
    },
    onError: (...args) => {
      onCustomError?.(...args);
    },
  });
};
