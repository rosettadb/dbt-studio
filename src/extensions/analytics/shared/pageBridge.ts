/**
 * What the two halves of the Analytics extension say to each other about an
 * Analytics page that is open in a window (`api.bridge`), and the shapes the
 * agent's page tools answer with. No React, no Electron: both halves import it.
 */

/** The one bridge operation of the extension. */
export const ANALYTICS_PAGE_OPERATION = 'page';

export type AnalyticsPageOp = 'read' | 'write' | 'run' | 'results';

/** What the main half asks the window. */
export interface AnalyticsPageRequest {
  connectionId: string;
  pageId: string;
  op: AnalyticsPageOp;
  args?: { markdownContent?: string };
}

/**
 * What the window answers: `open: false`, at once, when the page is not open
 * there, so the main half works on the stored page instead.
 */
export type AnalyticsPageAnswer<T = unknown> =
  | { open: false }
  | { open: true; data: T };

export type AnalyticsQueryStatus = 'idle' | 'running' | 'success' | 'error';

export interface AnalyticsQueryResultSummary {
  rowCount: number;
  columns: string[];
  rowsPreview: any[];
}

/** The queries of a page as the agent sees them: no full result sets. */
export interface AnalyticsPageResultsSummary {
  statuses: Record<string, AnalyticsQueryStatus>;
  errors: Record<string, string | null>;
  durations: Record<string, number | undefined>;
  results: Record<string, AnalyticsQueryResultSummary>;
}

/** How many rows of each query the agent is shown. */
export const ANALYTICS_PREVIEW_ROWS = 5;

/** Cuts the rows of each query down to a count, the columns and a preview. */
export function summarizePageResults(run: {
  results: Record<string, any[]>;
  statuses: Record<string, AnalyticsQueryStatus>;
  errors: Record<string, string | null>;
  durations: Record<string, number | undefined>;
}): AnalyticsPageResultsSummary {
  const results = Object.fromEntries(
    Object.entries(run.results).map(([queryName, rows]) => {
      const safeRows = Array.isArray(rows) ? rows : [];
      const firstRow = safeRows[0];
      const columns =
        firstRow && typeof firstRow === 'object' ? Object.keys(firstRow) : [];

      return [
        queryName,
        {
          rowCount: safeRows.length,
          columns,
          rowsPreview: safeRows.slice(0, ANALYTICS_PREVIEW_ROWS),
        },
      ];
    }),
  );

  return {
    statuses: run.statuses,
    errors: run.errors,
    durations: run.durations,
    results,
  };
}
