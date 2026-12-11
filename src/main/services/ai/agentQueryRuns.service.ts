/**
 * The result of the last SQL statement an agent ran, so
 * `studio_sql_get_agent_run_result` can read it.
 *
 * A statement the agent runs ends in one of two places:
 *
 *  - In the SQL Editor, when one is open for the connection. The query tool
 *    calls `recordQueryFired(conversationId)` and asks the editor to run it.
 *    The editor pushes the outcome with `storeRunResult(snapshot, pushedAt)`
 *    when it finishes, and `waitForRunResult` waits for a push that is newer
 *    than the moment the statement was fired.
 *
 *  - In the tool itself, when no editor is open. It stores the outcome with
 *    `storeRunResultOf(conversationId, snapshot)`, and `waitForRunResult`
 *    returns it at once.
 */

import type { QueryResultSnapshot } from '../../../types/backend';

// What the SQL Editor pushed, by SQL tab.
const lastRunResultByTab = new Map<string, QueryResultSnapshot>();
const lastRunResultPushedAtByTab = new Map<string, number>();

// When each conversation last fired a statement, keyed by String(conversationId).
// Keeps conversations that run at the same time apart.
const lastQueryFiredAtByConv = new Map<string, number>();

// What a query tool ran itself since the conversation last fired a statement.
const ownRunResultByConv = new Map<string, QueryResultSnapshot>();

// The latest push of any tab, for a wait without a tab.
let lastRunResult: QueryResultSnapshot | null = null;
let lastRunResultPushedAt: number = 0;
let lastQueryFiredAt: number = 0;

export class AgentQueryRunsService {
  static resetForFactoryReset(): void {
    lastRunResultByTab.clear();
    lastRunResultPushedAtByTab.clear();
    lastQueryFiredAtByConv.clear();
    ownRunResultByConv.clear();
    lastRunResult = null;
    lastRunResultPushedAt = 0;
    lastQueryFiredAt = 0;
  }

  /**
   * Called by studio_sql_query / studio_ducklake_query just BEFORE the
   * statement runs. Records the moment per conversation so
   * waitForRunResult() can tell a fresh result from an older one.
   *
   * @param conversationId  String representation of the active conversation ID.
   */
  static recordQueryFired(conversationId: string): void {
    const now = Date.now();
    lastQueryFiredAt = now;
    lastQueryFiredAtByConv.set(conversationId, now);
    ownRunResultByConv.delete(conversationId);
  }

  /**
   * Called when the SQL Editor pushes the outcome of a run.
   *
   * Only pushes with a pushedAt >= the last one are accepted, so a push that
   * arrives out of order does not replace a newer one.
   *
   * @param snapshot  The execution result snapshot.
   * @param pushedAt  Timestamp (Date.now()) recorded by the editor at push time.
   */
  static storeRunResult(snapshot: QueryResultSnapshot, pushedAt: number): void {
    // 1. Tab-specific storage: gated by per-tab timestamp.
    if (snapshot.tabId) {
      const lastTabPushedAt =
        lastRunResultPushedAtByTab.get(snapshot.tabId) ?? 0;
      if (pushedAt >= lastTabPushedAt) {
        lastRunResultByTab.set(snapshot.tabId, snapshot);
        lastRunResultPushedAtByTab.set(snapshot.tabId, pushedAt);
      }
    }

    // 2. Global storage: gated by global timestamp.
    if (pushedAt >= lastRunResultPushedAt) {
      lastRunResult = snapshot;
      lastRunResultPushedAt = pushedAt;
    }
  }

  /**
   * Called by a query tool that ran the statement itself, without the SQL
   * Editor: the outcome of the statement this conversation fired last.
   */
  static storeRunResultOf(
    conversationId: string,
    snapshot: QueryResultSnapshot,
  ): void {
    ownRunResultByConv.set(conversationId, snapshot);
  }

  /**
   * The last result this conversation has, without waiting: what the tool
   * ran itself, else the last push of the SQL Editor (of `tabId` when given).
   */
  static lastRunResultOf(
    conversationId: string,
    tabId?: string,
  ): QueryResultSnapshot | null {
    const ownResult = ownRunResultByConv.get(conversationId);
    if (ownResult) return ownResult;
    return tabId
      ? (lastRunResultByTab.get(tabId) ?? lastRunResult)
      : lastRunResult;
  }

  /**
   * Waits until a fresh run-result is available: the one the tool stored for
   * this conversation, or a push of the SQL Editor whose pushedAt is strictly
   * greater than the fire timestamp of this conversation.
   *
   * @param conversationId  String representation of the active conversation ID.
   * @param tabId           Optional tab ID. Omit to accept any tab's fresh result.
   * @param timeout         Max wait time in ms (default 35 000 ms).
   */
  static async waitForRunResult(
    conversationId: string,
    tabId?: string,
    timeout = 35_000,
  ): Promise<QueryResultSnapshot | null> {
    const POLL_MS = 500;
    const deadline = Date.now() + timeout;

    while (Date.now() < deadline) {
      const ownResult = ownRunResultByConv.get(conversationId);
      if (ownResult) return ownResult;

      const firedAt =
        lastQueryFiredAtByConv.get(conversationId) ?? lastQueryFiredAt;

      if (tabId) {
        // Check the specific tab's push timestamp.
        const pushedAt = lastRunResultPushedAtByTab.get(tabId) ?? 0;
        if (pushedAt > firedAt) {
          return lastRunResultByTab.get(tabId) ?? lastRunResult;
        }
      } else {
        // No tabId — accept the freshest result from ANY tab that arrived after
        // this conversation's fire time, or fall back to the global scalar.
        // Array.from().reduce() avoids for...of (iterator protocol banned by ESLint).
        const freshest = Array.from(
          lastRunResultPushedAtByTab.entries(),
        ).reduce<{ snapshot: QueryResultSnapshot | null; pushedAt: number }>(
          (acc, [tId, pAt]) => {
            if (pAt > firedAt && pAt > acc.pushedAt) {
              return {
                snapshot: lastRunResultByTab.get(tId) ?? null,
                pushedAt: pAt,
              };
            }
            return acc;
          },
          { snapshot: null, pushedAt: 0 },
        );
        if (freshest.snapshot) return freshest.snapshot;

        // Global scalar fallback for a push that carried no tab.
        if (lastRunResultPushedAt > firedAt) return lastRunResult;
      }

      // eslint-disable-next-line no-await-in-loop
      await new Promise<void>((resolve) => {
        setTimeout(resolve, POLL_MS);
      });
    }

    // eslint-disable-next-line no-console
    console.warn(
      '[AgentQueryRunsService] waitForRunResult timed out — returning current value',
    );
    return tabId
      ? (lastRunResultByTab.get(tabId) ?? lastRunResult)
      : lastRunResult;
  }
}
