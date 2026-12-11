import React from 'react';
import type { ChatContext } from './types';

/**
 * A chat piece rendered outside a chat window (a test, a preview) is
 * treated as part of the project chat.
 */
const DEFAULT_CONTEXT: ChatContext = {
  scope: 'project',
  toolMode: 'agent',
  isStreaming: false,
};

const Context = React.createContext<ChatContext>(DEFAULT_CONTEXT);

/** Gives everything inside a chat window what that chat is about. */
export const ChatContextProvider = Context.Provider;

/** What the chat this component is rendered in is about. */
export const useChatContext = (): ChatContext => React.useContext(Context);
