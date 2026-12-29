import React from 'react';
import type { Theme } from '@mui/material/styles';

/**
 * How a chat looks. `panel` is the chat docked next to a screen of the IDE:
 * compact, squared, as it always was. `workspace` is the chat of the AI
 * workspace: larger and rounded, in the look of the settings pages. What a
 * chat does is the same in both; only the look differs.
 */
export type ChatLook = 'panel' | 'workspace';

/** The widest the conversation of the full-window chat gets, in pixels. */
export const WORKSPACE_COLUMN_WIDTH = 920;

/**
 * The colour of the main area of the AI workspace, which lies behind its
 * sides and is darker than they are.
 */
export const workspaceMainColor = (theme: Theme): string =>
  theme.palette.mode === 'dark' ? theme.palette.background.default : '#ececec';

const ChatLookContext = React.createContext<ChatLook>('panel');

export const ChatLookProvider = ChatLookContext.Provider;

export const useChatLook = (): ChatLook => React.useContext(ChatLookContext);
