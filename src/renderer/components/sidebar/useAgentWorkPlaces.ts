import React from 'react';
import {
  getAgentRunScope,
  getAgentRunState,
  getRunningConversationIds,
  subscribeToRunningConversations,
} from '../../services/agentRuns.store';
import {
  findToolCallRenderer,
  useChatToolCallRenderers,
} from '../chat/contributions/registry';
import { STUDIO_CHAT_SCOPE } from '../../../types/agentEvents';
import { AI_WORKSPACE_ITEM_ID } from './elements';

const NOTHING: ReadonlySet<string> = new Set();

/**
 * The sidebar items with finished work the user has not looked at, for the
 * blink and the dot of their icons. When an answer of the assistant ends,
 * the screens its tools changed or ran something in (`navigationItemId` of
 * their tool-call renderers) have news; the AI workspace has news once one
 * of its answers ended. `shownItemId` is the item whose screen is shown:
 * what is in view is not news.
 */
export const useAgentWorkPlaces = (
  shownItemId: string | undefined,
): ReadonlySet<string> => {
  const renderers = useChatToolCallRenderers();
  const renderersRef = React.useRef(renderers);
  renderersRef.current = renderers;
  const shownItemIdRef = React.useRef(shownItemId);
  shownItemIdRef.current = shownItemId;
  const [withNews, setWithNews] = React.useState<ReadonlySet<string>>(NOTHING);

  React.useEffect(() => {
    // The runs going at the last look: one that is gone has ended.
    let followed: ReadonlyArray<number> = [];

    const lookAtEndedRuns = () => {
      const running = getRunningConversationIds();
      const news: string[] = [];
      followed
        .filter((conversationId) => !running.includes(conversationId))
        .forEach((conversationId) => {
          getAgentRunState(conversationId).contentParts.forEach((part) => {
            if (part.type !== 'tool-call' || part.status !== 'done') return;
            const renderer = findToolCallRenderer(
              renderersRef.current,
              part.toolName,
            );
            // What it changed or ran is new there; what it read is not.
            if (
              renderer?.navigationItemId &&
              (renderer.kind === 'write' || renderer.kind === 'run')
            ) {
              news.push(renderer.navigationItemId);
            }
          });
          if (getAgentRunScope(conversationId) === STUDIO_CHAT_SCOPE) {
            news.push(AI_WORKSPACE_ITEM_ID);
          }
        });
      followed = running;

      const freshNews = news.filter((id) => id !== shownItemIdRef.current);
      if (freshNews.length === 0) return;
      setWithNews((previous) =>
        freshNews.every((id) => previous.has(id))
          ? previous
          : new Set([...previous, ...freshNews]),
      );
    };

    lookAtEndedRuns();
    return subscribeToRunningConversations(lookAtEndedRuns);
  }, []);

  // The screen that is shown has nothing new any more.
  React.useEffect(() => {
    if (!shownItemId) return;
    setWithNews((previous) => {
      if (!previous.has(shownItemId)) return previous;
      const next = new Set(previous);
      next.delete(shownItemId);
      return next;
    });
  }, [shownItemId]);

  return withNews;
};
