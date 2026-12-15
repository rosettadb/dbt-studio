/**
 * Analytics Static Runtime
 *
 * Entry point compiled to a UMD/IIFE bundle (analytics-runtime.umd.js) that
 * is embedded into every exported static analytics site page.
 *
 * React, ReactDOM, MUI, and Recharts are declared as EXTERNAL in esbuild
 * (see scripts/build-analytics-runtime.mjs). They are served from CDN
 * in the generated HTML and mapped to globals via the esbuild banner shim.
 *
 * Build: node scripts/build-analytics-runtime.mjs
 * Output: resources/analytics-runtime.umd.js
 */

/* eslint-disable @typescript-eslint/no-var-requires */

import React, { useMemo, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { ThemeProvider, createTheme, CssBaseline } from '@mui/material';
import {
  snapshotKey,
  type InputState,
  type InputValue,
  type StaticQuerySnapshot,
} from '../../shared/analyticsBi';
import { AnalyticsPreview } from '../AnalyticsPreview';
import { AnalyticsPreviewErrorBoundary } from '../AnalyticsPreviewErrorBoundary';

export interface StaticPageData {
  pageTitle: string;
  markdown: string;
  queryResults: Record<string, any[]>;
  queryStatuses: Record<string, 'success' | 'error'>;
  queryErrors: Record<string, string | null>;
  themeMode: 'light' | 'dark';
  builtAt: string;
  truncated: Record<string, boolean>;
  /** Filter values the queries were run with (Plan 97). */
  inputs?: Record<
    string,
    { value: unknown; label?: unknown; start?: unknown; end?: unknown }
  >;
  /** Discrete inputs that are interactive in the exported HTML page. */
  interactiveInputs?: string[];
  /** Pre-computed results for affected queries, keyed by snapshotKey(). */
  querySnapshots?: Record<string, StaticQuerySnapshot>;
}

export const StaticAnalyticsPage: React.FC<{ data: StaticPageData }> = ({
  data,
}) => {
  const [inputs, setInputs] = useState<InputState>(() => data.inputs ?? {});
  const { interactiveInputs } = data;
  const hasSnapshots = Boolean(
    interactiveInputs && interactiveInputs.length > 0 && data.querySnapshots,
  );
  const interactiveSet = useMemo(
    () => (hasSnapshots ? new Set(interactiveInputs) : undefined),
    [hasSnapshots, interactiveInputs],
  );

  const activeSnap = useMemo(() => {
    if (!hasSnapshots || !interactiveInputs || !data.querySnapshots) {
      return undefined;
    }
    return data.querySnapshots[snapshotKey(interactiveInputs, inputs)];
  }, [hasSnapshots, interactiveInputs, data.querySnapshots, inputs]);

  const queryCache = useMemo(
    () =>
      activeSnap
        ? { ...data.queryResults, ...activeSnap.queryResults }
        : data.queryResults,
    [data.queryResults, activeSnap],
  );
  const queryStatuses = useMemo(
    () =>
      (activeSnap
        ? { ...data.queryStatuses, ...activeSnap.queryStatuses }
        : data.queryStatuses) as Record<
        string,
        'idle' | 'running' | 'success' | 'error'
      >,
    [data.queryStatuses, activeSnap],
  );
  const queryErrors = useMemo(
    () =>
      activeSnap
        ? { ...data.queryErrors, ...activeSnap.queryErrors }
        : data.queryErrors,
    [data.queryErrors, activeSnap],
  );

  const handleInputChange = useMemo(() => {
    if (!hasSnapshots || !interactiveSet || !interactiveInputs) {
      return undefined;
    }
    return (name: string, value: InputValue) => {
      if (!interactiveSet.has(name)) return;
      setInputs((prev) => {
        const next = { ...prev, [name]: value };
        const nextKey = snapshotKey(interactiveInputs, next);
        return data.querySnapshots && nextKey in data.querySnapshots
          ? next
          : prev;
      });
    };
  }, [hasSnapshots, interactiveSet, interactiveInputs, data.querySnapshots]);

  return (
    <AnalyticsPreview
      markdownContent={data.markdown}
      queryCache={queryCache}
      queryStatuses={queryStatuses}
      queryErrors={queryErrors}
      inputs={inputs}
      onInputChange={handleInputChange}
      interactiveInputs={hasSnapshots ? interactiveInputs : undefined}
    />
  );
};

/**
 * Mount the analytics page into the given container element.
 * Called by each exported HTML page's inline <script> block:
 *
 *   AnalyticsRuntime.mount(document.getElementById('root'), window.__ANALYTICS_PAGE_DATA__);
 */
export function mount(container: HTMLElement, data: StaticPageData): void {
  try {
    const muiTheme = createTheme({
      palette: { mode: data.themeMode },
      typography: { fontFamily: 'Roboto, sans-serif' },
    });

    const root = ReactDOM.createRoot(container);
    root.render(
      <React.StrictMode>
        <ThemeProvider theme={muiTheme}>
          <CssBaseline />
          <AnalyticsPreviewErrorBoundary>
            <StaticAnalyticsPage data={data} />
          </AnalyticsPreviewErrorBoundary>
        </ThemeProvider>
      </React.StrictMode>,
    );
  } catch (err: any) {
    // eslint-disable-next-line no-param-reassign
    container.innerHTML = `
      <div style="padding:32px;font-family:Roboto,sans-serif;color:#d32f2f">
        <h2 style="margin:0 0 8px">Analytics Runtime Error</h2>
        <p style="margin:0;font-size:14px">${String(err?.message ?? 'Unknown error').replace(/</g, '&lt;')}</p>
      </div>`;
  }
}
