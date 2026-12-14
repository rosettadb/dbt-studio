import React from 'react';
import { createPortal } from 'react-dom';
import { Box, Typography } from '@mui/material';
import type { ChatContext } from './contributions/types';

/**
 * The preview panel of the full-window chat: the side panel a card of the
 * conversation (a query with its rows, a notebook cell with its output)
 * moves its result into, so it stays in view while the user reads on.
 *
 * The card keeps what it shows: it renders the result through a portal
 * into the panel instead of under itself, so nothing is copied and what the
 * panel shows is always what the card has. One card is in the panel at a
 * time; closing the panel puts its result back under the card.
 */

/** The id of the preview panel among the side panels. */
export const CHAT_PREVIEW_PANEL_ID = 'studio.preview';

export interface ChatPreviewHost {
  /** False where the chat has no side panels (a chat next to a screen). */
  available: boolean;
  /** The element of the open panel, or null while it is closed. */
  target: HTMLElement | null;
  /** The card whose result is in the panel. */
  ownerKey: string | null;
  setTarget: (element: HTMLElement | null) => void;
  /** Puts the result of a card into the panel and opens the panel. */
  show: (key: string) => void;
  /** Takes the result of a card out of the panel. */
  hide: (key: string) => void;
}

const NO_HOST: ChatPreviewHost = {
  available: false,
  target: null,
  ownerKey: null,
  setTarget: () => undefined,
  show: () => undefined,
  hide: () => undefined,
};

const Context = React.createContext<ChatPreviewHost>(NO_HOST);

/** Given by the chat window, which owns the side panels. */
export const ChatPreviewProvider = Context.Provider;

export interface ChatPreview {
  /** Whether this chat can show a result in the side panel at all. */
  available: boolean;
  /** True while the result of this card is in the open panel. */
  isShown: boolean;
  /** Moves the result into the panel, or back under the card. */
  toggle: () => void;
  /**
   * Where the result goes: `inPanel` rendered into the panel while it is
   * shown there, `inline` under the card otherwise.
   */
  place: (inline: React.ReactNode, inPanel: React.ReactNode) => React.ReactNode;
}

/**
 * For a card of the conversation that has a result worth keeping in view.
 * `key` names the card among the cards of the conversation (the id of its
 * tool call).
 */
export const useChatPreview = (key: string): ChatPreview => {
  const host = React.useContext(Context);
  const { available, target, ownerKey, show, hide } = host;
  const isOwner = ownerKey === key;
  const isShown = available && isOwner && target !== null;

  // A card that goes away (another conversation is shown) leaves the panel.
  React.useEffect(() => () => hide(key), [hide, key]);

  const toggle = React.useCallback(() => {
    if (isShown) hide(key);
    else show(key);
  }, [isShown, hide, show, key]);

  const place = React.useCallback(
    (inline: React.ReactNode, inPanel: React.ReactNode) =>
      // In a fragment: a portal is not a node to the prop types of the
      // component it is placed in.
      isShown && target ? <>{createPortal(inPanel, target)}</> : inline,
    [isShown, target],
  );

  return { available, isShown, toggle, place };
};

/** What the preview panel shows: the result of the card that is in it. */
export const ChatPreviewPanel: React.FC<ChatContext> = () => {
  const { ownerKey, setTarget } = React.useContext(Context);
  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      {!ownerKey && (
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{ p: 2, fontSize: '0.8rem' }}
        >
          Nothing is shown here yet. Use &quot;Show in side panel&quot; on a
          query or a notebook cell of the conversation to keep its result in
          view.
        </Typography>
      )}
      <Box
        ref={setTarget}
        data-testid="chat-preview-panel"
        sx={{ flex: 1, minHeight: 0, p: ownerKey ? 1.5 : 0 }}
      />
    </Box>
  );
};
