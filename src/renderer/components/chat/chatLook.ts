import React from 'react';

/**
 * How a chat looks. `panel` is the chat docked next to a screen of the IDE:
 * compact, squared, as it always was. `workspace` is the chat of the AI
 * workspace: larger and rounded, in the look of the settings pages. What a
 * chat does is the same in both; only the look differs.
 */
export type ChatLook = 'panel' | 'workspace';

const ChatLookContext = React.createContext<ChatLook>('panel');

export const ChatLookProvider = ChatLookContext.Provider;

export const useChatLook = (): ChatLook => React.useContext(ChatLookContext);
