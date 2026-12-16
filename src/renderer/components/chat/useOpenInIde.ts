import React from 'react';
import { useNavigate } from 'react-router-dom';
import useAppContext from '../../hooks/useAppContext';

/**
 * Goes from a chat to a screen of the IDE: `open('/app/sql', state)`
 * navigates there with `state` as the `location.state` of the screen, and
 * leaves the AI workspace when the chat is the full-window one. Leaving is
 * said outright: the workspace follows a change of route by itself, but a
 * screen the IDE is already on is no change of route.
 */
export const useOpenInIde = (): ((to: string, state?: unknown) => void) => {
  const navigate = useNavigate();
  const { setIsAiWorkspace } = useAppContext();
  return React.useCallback(
    (to: string, state?: unknown) => {
      navigate(to, state === undefined ? undefined : { state });
      setIsAiWorkspace?.(false);
    },
    [navigate, setIsAiWorkspace],
  );
};
