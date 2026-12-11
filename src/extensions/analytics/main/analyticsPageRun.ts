/**
 * Runs the SQL blocks of a stored Analytics page in the main process, for the
 * agent, when the page is not open in a window. Works like "Run all" of the
 * Analytics editor (`useAnalyticsPageRuntime`): the same page graph, the same
 * order, the same 500-row cap; the inputs of the page have their default
 * values, as nobody is there to pick others.
 */
import ConnectorsService from '../../../extensionApi/studioMain/connectorsService';
import DuckLakeService from '../../../extensionApi/studioMain/duckLakeService';
import { isReadOnlySql } from '../../../extensionApi/studioMain/sqlTools';
import {
  buildPageGraph,
  defaultFromOptions,
  defaultInputState,
  parsePage,
  resolveQuerySql,
  type InputState,
} from '../shared/analyticsBi';
import { normalizeAnalyticsRows } from '../shared/analyticsRows';
import {
  summarizePageResults,
  type AnalyticsPageResultsSummary,
  type AnalyticsQueryStatus,
} from '../shared/pageBridge';

// As the Analytics editor (`executeAnalyticsQuery`).
const ROW_LIMIT = 500;
// How many pages keep the outcome of their last run.
const MAX_KEPT_RUNS = 50;

interface QueryOutcome {
  status: 'success' | 'error';
  data: any[];
  error: string | null;
  duration?: number;
}

// The outcome of the last run of a page, by connection and page.
const lastRuns = new Map<string, AnalyticsPageResultsSummary>();
const runKey = (connectionId: string, pageId: string) =>
  `${connectionId}\n${pageId}`;

async function executeQuery(
  connectionId: string,
  sql: string,
): Promise<QueryOutcome> {
  try {
    const response = connectionId.startsWith('ducklake-')
      ? await DuckLakeService.executeQuery({
          instanceId: connectionId.replace('ducklake-', ''),
          query: sql,
          limit: ROW_LIMIT,
          offset: 0,
        })
      : await ConnectorsService.executeQueryForConnection({
          connectionId,
          query: `SELECT * FROM (\n${sql}\n) AS _limit_wrapper LIMIT ${ROW_LIMIT}`,
        });

    if (!response.success) {
      return {
        status: 'error',
        data: [],
        error: response.error ?? 'Query failed',
        duration: response.duration,
      };
    }
    return {
      status: 'success',
      data: normalizeAnalyticsRows((response.data ?? []).slice(0, ROW_LIMIT)),
      error: null,
      duration: response.duration,
    };
  } catch (error: any) {
    return {
      status: 'error',
      data: [],
      error: error?.message ?? 'Unknown error',
    };
  }
}

/** Said on a block the user did not allow to run. */
export const WRITE_DENIED_ERROR =
  'Not run: this block is not a plain read, and the user did not allow it.';

/**
 * Runs every SQL block of the page, in dependency order, and keeps the
 * outcome for `getStoredPageRun`.
 *
 * Nobody watches a page that is not open, so a block that is not clearly a
 * read (`isReadOnlySql`) only runs when `confirmWrite` allows it: the tool
 * asks the user there. Without `confirmWrite` such a block does not run.
 */
export async function runStoredPage(
  connectionId: string,
  pageId: string,
  markdownContent: string,
  confirmWrite?: (blockName: string, sql: string) => Promise<boolean>,
): Promise<AnalyticsPageResultsSummary> {
  const results: Record<string, any[]> = {};
  const statuses: Record<string, AnalyticsQueryStatus> = {};
  const errors: Record<string, string | null> = {};
  const durations: Record<string, number | undefined> = {};

  const graph = buildPageGraph(parsePage(markdownContent).nodes);

  if (graph.errors.length > 0) {
    // A page whose blocks do not fit together runs nothing; each problem is
    // reported on its block.
    const fallback = graph.order[0] ?? Array.from(graph.queries.keys())[0];
    graph.errors.forEach((error) => {
      const target = error.blockName ?? fallback;
      if (!target) return;
      statuses[target] = 'error';
      errors[target] = error.message;
    });
  } else {
    const inputs: InputState = defaultInputState(graph.inputs);
    const runQuery = async (name: string): Promise<void> => {
      let sql: string;
      try {
        sql = resolveQuerySql(graph, name, inputs);
      } catch (error) {
        statuses[name] = 'error';
        errors[name] = (error as Error).message;
        return;
      }
      if (!isReadOnlySql(sql) && !(await confirmWrite?.(name, sql))) {
        statuses[name] = 'error';
        errors[name] = WRITE_DENIED_ERROR;
        return;
      }
      const outcome = await executeQuery(connectionId, sql);
      results[name] = outcome.data;
      errors[name] = outcome.error;
      durations[name] = outcome.duration;
      statuses[name] = outcome.status;

      if (outcome.status !== 'success') return;
      graph.inputs.forEach((def) => {
        if (def.optionsQuery !== name || inputs[def.name] !== undefined) {
          return;
        }
        const value = defaultFromOptions(def, outcome.data);
        if (value) inputs[def.name] = value;
      });
    };
    // One after the other: a later query may need the default an earlier
    // one gives an input.
    await graph.order.reduce(
      (chain, name) => chain.then(() => runQuery(name)),
      Promise.resolve(),
    );
  }

  const summary = summarizePageResults({
    results,
    statuses,
    errors,
    durations,
  });
  const key = runKey(connectionId, pageId);
  lastRuns.delete(key);
  lastRuns.set(key, summary);
  if (lastRuns.size > MAX_KEPT_RUNS) {
    lastRuns.delete(lastRuns.keys().next().value as string);
  }
  return summary;
}

/** The outcome of the last `runStoredPage` of the page, if it ran. */
export const getStoredPageRun = (
  connectionId: string,
  pageId: string,
): AnalyticsPageResultsSummary | undefined =>
  lastRuns.get(runKey(connectionId, pageId));

/** Forgets every kept outcome. */
export const clearStoredPageRuns = (): void => {
  lastRuns.clear();
};
