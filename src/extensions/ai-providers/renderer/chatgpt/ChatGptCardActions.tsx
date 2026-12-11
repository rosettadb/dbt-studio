import React from 'react';
import { Button } from '@mui/material';
import { Login, Logout } from '@mui/icons-material';
import { toast } from 'react-toastify';
import type { AiProviderCardActionsProps } from '../../../../extensionApi/renderer';
import { useSignOutChatGpt } from './useChatGptSignIn';

/**
 * Sign in / Sign out on the card of a ChatGPT provider. Signing in opens
 * the Edit dialog, which holds the sign-in.
 */
export const ChatGptCardActions: React.FC<AiProviderCardActionsProps> = ({
  provider,
  config,
  onEdit,
  onRefresh,
}) => {
  const { mutate: signOut, isLoading: isSigningOut } = useSignOutChatGpt({
    onSuccess: () => {
      toast.success('Signed out of ChatGPT.');
      onRefresh();
    },
    onError: (error) => {
      toast.error(`Failed to sign out: ${error.message}`);
    },
  });

  if (config.signedOut === true) {
    return (
      <Button size="small" startIcon={<Login />} onClick={onEdit}>
        Sign in
      </Button>
    );
  }
  return (
    <Button
      size="small"
      startIcon={<Logout />}
      onClick={() => provider.id && signOut(provider.id)}
      disabled={isSigningOut}
    >
      Sign out
    </Button>
  );
};
