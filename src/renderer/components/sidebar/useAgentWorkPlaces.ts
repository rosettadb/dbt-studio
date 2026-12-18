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

/** While a run goes, how often its tools are looked at. */
const RUN_LOOK_INTERVAL_MS = 500;

/**
 * How long a screen pulses at least once a tool there was seen: one ring of
 * the sidebar's pulse (1.6s). A quick tool (a query) may start and finish
 * between two looks, and would not pulse at all.
 */
const MIN_PULSE_MS = 1600;

const NOTHING: ReadonlySet<string> = new Set();

const isSameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
  a.size === b.size && [...a].every((id) => b.has(id));

export interface AgentWorkPlaces {
  /** The sidebar items whose screen a running tool works in. */
  working: ReadonlySet<string>;
  /** The sidebar items with finished work the user has not looked at. */
  withNews: ReadonlySet<string>;
}

/**
 * Where the assistant works, for the icons of the sidebar: the screens its
 * running tools work in (`navigationItemId` of their tool-call renderers),
 * and the ones a finished tool changed or ran something in. The AI workspace is
 * working while one of its conversations runs, and has news once that run
 * ended. `shownItemId` is the item whose screen is shown: what is in view
 * is not news.
 */
export const useAgentWorkPlaces = (
  shownItemId: string | undefined,
): AgentWorkPlaces => {
  const renderers = useChatToolCallRenderers();
  const renderersRef = React.useRef(renderers);
  renderersRef.current = renderers;
  const shownItemIdRef = React.useRef(shownItemId);
  shownItemIdRef.current = shownItemId;
  const [working, setWorking] = React.useState<ReadonlySet<string>>(NOTHING);
  const [withNews, setWithNews] = React.useState<ReadonlySet<string>>(NOTHING);

  React.useEffect(() => {
    // The tool calls that made news already: each counts once.
    const countedToolCallIds = new Set<string>();
    // The tool calls seen by a look, and until when the screen of one that
    // was just seen keeps pulsing.
    const seenToolCallIds = new Set<string>();
    const pulseUntil = new Map<string, number>();
    // The runs of the last look: one that is gone has ended.
    let followed: ReadonlyArray<number> = [];
    let timer: number | undefined;

    const look = () => {
      const now = Date.now();
      const running = getRunningConversationIds();
      const nowWorking = new Set<string>();
      const news: string[] = [];
      // The runs going, and those that ended since the last look (their
      // last tools finished in between).
      new Set([...followed, ...running]).forEach((conversationId) => {
        getAgentRunState(conversationId).contentParts.forEach((part) => {
          if (part.type !== 'tool-call') return;
          const renderer = findToolCallRenderer(
            renderersRef.current,
            part.toolName,
          );
          const itemId = renderer?.navigationItemId;
          if (!itemId) return;
          if (!seenToolCallIds.has(part.toolCallId)) {
            seenToolCallIds.add(part.toolCallId);
            pulseUntil.set(itemId, now + MIN_PULSE_MS);
          }
          if (part.status === 'running') {
            nowWorking.add(itemId);
          } else if (
            part.status === 'done' &&
            // What it changed or ran is new there; what it read is not.
            (renderer.kind === 'write' || renderer.kind === 'run') &&
            !countedToolCallIds.has(part.toolCallId)
          ) {
            countedToolCallIds.add(part.toolCallId);
            news.push(itemId);
          }
        });
      });
      const isWorkspaceRun = (conversationId: number) =>
        getAgentRunScope(conversationId) === STUDIO_CHAT_SCOPE;
      if (running.some(isWorkspaceRun)) nowWorking.add(AI_WORKSPACE_ITEM_ID);
      pulseUntil.forEach((until, itemId) => {
        if (until > now) nowWorking.add(itemId);
        else pulseUntil.delete(itemId);
      });
      if (followed.some((id) => !running.includes(id) && isWorkspaceRun(id))) {
        news.push(AI_WORKSPACE_ITEM_ID);
      }
      followed = running;

      setWorking((previous) =>
        isSameSet(previous, nowWorking) ? previous : nowWorking,
      );
      const freshNews = news.filter((id) => id !== shownItemIdRef.current);
      if (freshNews.length > 0) {
        setWithNews((previous) =>
          freshNews.every((id) => previous.has(id))
            ? previous
            : new Set([...previous, ...freshNews]),
        );
      }

      // The tools a run starts are only seen by looking: twice a second
      // while one goes or a screen still pulses, not at all otherwise.
      const keepLooking = running.length > 0 || pulseUntil.size > 0;
      if (keepLooking && timer === undefined) {
        timer = window.setInterval(look, RUN_LOOK_INTERVAL_MS);
      } else if (!keepLooking && timer !== undefined) {
        window.clearInterval(timer);
        timer = undefined;
      }
    };

    look();
    const unsubscribe = subscribeToRunningConversations(look);
    return () => {
      unsubscribe();
      if (timer !== undefined) window.clearInterval(timer);
    };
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

  return { working, withNews };
};
