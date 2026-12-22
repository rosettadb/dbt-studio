/**
 * AnalyticsEditor
 *
 * Full-featured Evidence-style analytics page editor with:
 * - Monaco markdown editor (left pane) with SQL autocomplete inside ```sql blocks
 * - Canvas as the page: rendered blocks with edit controls on hover; the Markdown
 *   source opens beside it on request
 * - Auto-save with 1-second debounce (same pattern as NotebookEditor)
 * - "Run All Queries" engine that executes every ```sql block sequentially
 * - Ctrl+Shift+Enter keyboard shortcut to run all queries
 */
import React, {
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
} from 'react';
import {
  Box,
  Button,
  Typography,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Tooltip,
  useTheme,
} from '@mui/material';
import {
  Code,
  ContentCopy,
  Edit as EditIcon,
  Check,
  InsertChart,
  LockOutlined,
  MoreHoriz,
  PlayArrow,
  Redo,
  Undo,
} from '@mui/icons-material';
import { z } from 'zod';
import MonacoEditor from '@monaco-editor/react';
import SplitPane, { Pane } from 'split-pane-react';
import 'split-pane-react/esm/themes/default.css';
import * as monaco from 'monaco-editor';
import {
  useCreateAnalyticsPage,
  useGetAnalyticsPages,
  useUpdateAnalyticsPage,
} from './analyticsPages.controller';
import {
  useSchemaForConnection,
  useMonacoAutocomplete,
} from '../../../extensionApi/studio/hooks';
import { useSchemaObjectDrop } from '../../../extensionApi/studio/schemaObjectDrop';
import { executeAnalyticsQuery } from './utils/analyticsQueryEngine';
import { AnalyticsPreview } from './AnalyticsPreview';
import { Canvas, type CanvasHistoryState } from './bi/canvas/Canvas';
import {
  QueryExecutor,
  useAnalyticsPageRuntime,
} from './bi/runtime/useAnalyticsPageRuntime';
import { QueryStatusMenu } from './bi/ui/QueryStatusMenu';
import {
  duplicateMarkdown,
  executeExampleQuery,
  getExamplePage,
  requestOpenAnalyticsPage,
} from './bi/examples';
import { DuplicateExampleNoticeDialog } from './bi/examples/DuplicateExampleNoticeDialog';
import { AnalyticsPreviewErrorBoundary } from './AnalyticsPreviewErrorBoundary';
import {
  AnalyticsEditorResultsSummary,
  registerAnalyticsEditorBridge,
} from './analyticsEditorBridge.service';
import { summarizePageResults } from '../shared/pageBridge';
import {
  countDiagnostics,
  diagnosePage,
  type PageDiagnostic,
} from '../shared/analyticsBi';
import { ProblemCounts, ProblemsPanel } from './ProblemsPanel';
import {
  getAllComponentDefinitions,
  getComponentDefinition,
  getTier1ComponentNames,
} from './registry/analyticsComponentRegistry';

interface AnalyticsEditorProps {
  connectionId: string;
  pageId: string;
  onSchemaChange?: () => void;
}

// Sash separator — same style used in notebooks/sql screens
const VerticalSash = (_: number, active: boolean) => (
  <Box
    sx={{
      width: '100%',
      height: '100%',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      bgcolor: active ? 'primary.main' : 'transparent',
      transition: 'background-color 0.15s',
      '&:hover': { bgcolor: 'action.hover' },
      cursor: 'col-resize',
    }}
  >
    <Box
      sx={{
        width: 1,
        height: '60%',
        bgcolor: active ? 'primary.main' : 'divider',
        borderRadius: 1,
      }}
    />
  </Box>
);

// Module-level singleton for the markdown SQL completion provider.
// Re-uses the same singleton pattern as NotebookEditor.
let analyticsCompletionProvider: monaco.IDisposable | null = null;
const analyticsCompletionsRef = { current: [] as any[] };

const ANALYTICS_STARTER_TEMPLATE = `---
title: My Analytics Page
---

Write your SQL queries below, then use component tags to visualize them.

\`\`\`sql orders
SELECT
  date_trunc('month', order_date) AS month,
  COUNT(*) AS order_count,
  SUM(total_amount) AS revenue
FROM orders
GROUP BY 1
ORDER BY 1
\`\`\`

<BarChart data={orders} x="month" y="revenue" title="Monthly Revenue" />

<DataTable data={orders} title="Orders by Month" />
`;

export const AnalyticsEditor: React.FC<AnalyticsEditorProps> = ({
  connectionId,
  pageId,
  onSchemaChange,
}) => {
  const theme = useTheme();
  const isDarkMode = theme.palette.mode === 'dark';

  const { data: pages = [] } = useGetAnalyticsPages(connectionId);
  // Read-only example dashboards are bundled, not stored.
  const example = useMemo(() => getExamplePage(pageId), [pageId]);
  const page = useMemo(
    () =>
      example
        ? {
            id: example.id,
            title: example.title,
            markdownContent: example.markdown,
          }
        : pages.find((p) => p.id === pageId),
    [example, pages, pageId],
  );
  const updateAnalyticsPage = useUpdateAnalyticsPage();
  const createAnalyticsPage = useCreateAnalyticsPage();

  // ── Editor state ──────────────────────────────────────────────────────
  const [markdownContent, setMarkdownContent] = useState('');
  // Page whose content is in `markdownContent`. Set in the same update as the
  // content, so the runtime never sees a new page id with the old markdown.
  const [loadedPageId, setLoadedPageId] = useState<string | null>(null);
  const [isEditorDirty, setIsEditorDirty] = useState(false);
  // The page's Markdown as last loaded from or saved to its file. A stored
  // version that differs from it was changed outside this editor.
  const lastSyncedRef = useRef<string | null>(null);
  // Tracks local edits vs acknowledged saves so in-flight or failed writes
  // still protect unsaved Markdown from being overwritten by external refreshes.
  const editVersionRef = useRef(0);
  const savedVersionRef = useRef(0);
  const loadedPageIdRef = useRef<string | null>(null);
  // A change made outside Studio while this editor had unsaved edits: kept
  // here until the user picks one version, and autosave waits meanwhile.
  const [outsideChange, setOutsideChange] = useState<string | null>(null);
  const outsideChangeRef = useRef<string | null>(null);
  useEffect(() => {
    outsideChangeRef.current = outsideChange;
  }, [outsideChange]);
  // The canvas is the page. The Markdown source opens beside it on request.
  const [splitSizes, setSplitSizes] = useState<
    [number | string, number | string]
  >(['65%', '35%']);
  const [editorOpen, setEditorOpen] = useState(false);
  // The Problems panel under the Markdown source (Plan 101a).
  const [problemsOpen, setProblemsOpen] = useState(true);
  const [editorReady, setEditorReady] = useState(false);
  const [canvasHistory, setCanvasHistory] = useState<CanvasHistoryState | null>(
    null,
  );
  const [moreAnchor, setMoreAnchor] = useState<HTMLElement | null>(null);
  // Pages open in preview. Edit mode shows the element panel and edit controls.
  const [editing, setEditing] = useState(false);
  // Header icon buttons share the notebook action look: a thin square outline.
  const headerButtonSx = {
    border: 1,
    borderColor: 'divider',
    borderRadius: 1,
    width: 28,
    height: 28,
  };
  // Menu rows close the menu, then run their action.
  const runFromMenu = (action: () => void) => {
    setMoreAnchor(null);
    action();
  };
  const [duplicateConfirmOpen, setDuplicateConfirmOpen] = useState(false);

  // ── Query execution + inputs (Plan 97 page runtime) ────────────────────
  const executeQuery = useCallback<QueryExecutor>(
    ({ queryName, sql, inputs }) =>
      example
        ? executeExampleQuery(example, { queryName, inputs })
        : executeAnalyticsQuery({ queryName, sql, connectionId }),
    [example, connectionId],
  );
  const runtime = useAnalyticsPageRuntime({
    markdown: markdownContent,
    execute: executeQuery,
    cacheScope: `${connectionId}|${loadedPageId ?? ''}`,
    // Run every query once the page's own markdown is loaded, so charts render on open.
    autoRun: loadedPageId === pageId,
    onSchemaChange,
  });
  const queryCache = runtime.results;
  const queryStatuses = runtime.statuses;
  const queryErrors = runtime.errors;
  const queryDurations = runtime.durations;
  const isRunningQueries = runtime.isRunning;

  // ── Component snippet templates for slash commands ──────────────────
  const componentSnippets: Record<string, string> = {
    Value: `<Value data={} value="" fmt="" />`,
    BigValue: `<BigValue data={} value="" label="" fmt="" />`,
    Delta: `<Delta data={} value="" comparison="" />`,
    DataTable: `<DataTable data={} title="" />`,
    BarChart: `<BarChart data={} x="" y="" title="" />`,
    LineChart: `<LineChart data={} x="" y="" title="" />`,
    AreaChart: `<AreaChart data={} x="" y="" title="" />`,
    PieChart: `<PieChart data={} x="" y="" />`,
    DonutChart: `<DonutChart data={} x="" y="" />`,
    ScatterChart: `<ScatterChart data={} x="" y="" />`,
    Alert: `<Alert severity="info">\n  \n</Alert>`,
    Accordion: `<Accordion title="">\n  \n</Accordion>`,
    Tabs: `<Tabs>\n  <Tab title="First">\n    \n  </Tab>\n</Tabs>`,
    Tab: `<Tab title="">\n  \n</Tab>`,
    Grid: `<Grid columns={2}>\n  <Box>Item 1</Box>\n  <Box>Item 2</Box>\n</Grid>`,
    Stack: `<Stack spacing={2}>\n  <Box>Item</Box>\n  <Box>Item</Box>\n</Stack>`,
    Box: `<Box p={2}>\n  Content\n</Box>`,
    ButtonGroup: `<ButtonGroup options={} default="" />`,
    Select: `<Select data={} value="" label="" />`,
    DateRange: `<DateRange title="" />`,
    Checkbox: `<Checkbox label="" default={false} />`,
    NumberInput: `<NumberInput label="" default={0} />`,
    TextInput: `<TextInput label="" placeholder="" />`,
  };

  // ── Refs ──────────────────────────────────────────────────────────────
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSyncingRef = useRef(false);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const completionProviderRef = useRef<monaco.IDisposable | null>(null);
  const hoverProviderRef = useRef<monaco.IDisposable | null>(null);
  const markdownContentRef = useRef('');
  const runAllQueriesRef = useRef<() => Promise<void>>(async () => undefined);

  // Tables and columns dragged from the Data tab drop in as their names, or
  // with Shift as a SELECT (see useSchemaObjectDrop). Monaco's own drop would
  // insert the dragged text as is. Example pages are read-only. The SELECT has
  // no `;`: the query engine wraps each sql block in a subquery.
  const editorBoxRef = useRef<HTMLDivElement>(null);
  const getEditor = useCallback(() => editorRef.current, []);
  useSchemaObjectDrop(editorBoxRef, getEditor, {
    enabled: editorOpen && !example,
    omitStatementTerminator: true,
  });

  // ── Schema for SQL autocomplete ───────────────────────────────────────
  const { data: schemaData } = useSchemaForConnection(connectionId);
  const completions = useMonacoAutocomplete(
    schemaData?.tables || null,
    schemaData?.duckLakeSchema || null,
  );

  // ── Diagnostics: red and yellow squiggles, Problems panel ────────────
  // Checked shortly after typing stops, against the page and the schema.
  // The snapshot keeps the page it was taken from, so a page just opened
  // never shows the problems of the page before it while the timer runs.
  const [diagnosed, setDiagnosed] = useState<{
    connectionId: string;
    pageId: string | null;
    markdown: string;
  }>({ connectionId, pageId: null, markdown: '' });
  useEffect(() => {
    const timer = setTimeout(
      () =>
        setDiagnosed({
          connectionId,
          pageId: loadedPageId,
          markdown: markdownContent,
        }),
      300,
    );
    return () => clearTimeout(timer);
  }, [markdownContent, loadedPageId, connectionId]);
  const schemaTables = useMemo(
    () =>
      schemaData?.tables
        ? schemaData.tables.map((t) => ({ name: t.name, schema: t.schema }))
        : null,
    [schemaData?.tables],
  );
  const diagnostics = useMemo<PageDiagnostic[]>(
    () =>
      example ||
      loadedPageId !== pageId ||
      diagnosed.pageId !== pageId ||
      diagnosed.connectionId !== connectionId
        ? []
        : diagnosePage(diagnosed.markdown, {
            tables: schemaTables,
            queryErrors,
          }),
    [
      example,
      loadedPageId,
      pageId,
      connectionId,
      diagnosed,
      schemaTables,
      queryErrors,
    ],
  );
  const problemCounts = useMemo(
    () => countDiagnostics(diagnostics),
    [diagnostics],
  );

  useEffect(() => {
    if (!editorOpen) setEditorReady(false);
  }, [editorOpen]);
  // An example opens without its source, and is never in edit mode; a page
  // opened in preview doesn't keep the source pane of the page before it.
  useEffect(() => {
    if (example) setEditing(false);
    if (example || !editing) setEditorOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId]);
  useEffect(() => {
    const model = editorRef.current?.getModel?.();
    const markerApi = (monaco as any)?.editor;
    if (!editorReady || !model || !markerApi?.setModelMarkers) return;
    const severity = (monaco as any).MarkerSeverity ?? { Error: 8, Warning: 4 };
    markerApi.setModelMarkers(
      model,
      'rosetta-analytics',
      diagnostics.map((d) => ({
        severity: d.severity === 'error' ? severity.Error : severity.Warning,
        message: d.message,
        source: 'Analytics',
        startLineNumber: d.line,
        startColumn: d.column,
        endLineNumber: d.endLine,
        endColumn: d.endColumn,
      })),
    );
  }, [diagnostics, editorReady]);

  const revealProblem = useCallback((d: PageDiagnostic) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.setSelection({
      startLineNumber: d.line,
      startColumn: d.column,
      endLineNumber: d.endLine,
      endColumn: d.endColumn,
    });
    editor.revealLineInCenter(d.line);
    editor.focus();
  }, []);

  const openProblems = useCallback(() => {
    setEditing(true);
    setEditorOpen(true);
    setProblemsOpen(true);
  }, []);

  // Keep the singleton ref updated so the provider always uses fresh completions
  useEffect(() => {
    analyticsCompletionsRef.current = completions;
  }, [completions]);

  useEffect(() => {
    markdownContentRef.current = markdownContent;
  }, [markdownContent]);

  useEffect(() => {
    return () => {
      if (completionProviderRef.current) {
        completionProviderRef.current.dispose();
      }
      if (hoverProviderRef.current) {
        hoverProviderRef.current.dispose();
      }
      analyticsCompletionProvider = null;
    };
  }, []);

  // ── Page data → editor sync ───────────────────────────────────────────
  useEffect(() => {
    if (page?.markdownContent !== undefined) {
      isSyncingRef.current = true;
      const content = page.markdownContent || ANALYTICS_STARTER_TEMPLATE;
      setMarkdownContent(content);
      setLoadedPageId(page.id);
      loadedPageIdRef.current = page.id;
      editVersionRef.current += 1;
      savedVersionRef.current = editVersionRef.current;
      setIsEditorDirty(false);
      lastSyncedRef.current = page.markdownContent;
      setOutsideChange(null);
      setTimeout(() => {
        isSyncingRef.current = false;
      }, 0);
    }
  }, [page?.id]);

  // ── The same page changed outside this editor (another app, a backup
  // restore, the agent on a stored page) ─────────────────────────────────
  const loadStoredContent = useCallback((stored: string) => {
    isSyncingRef.current = true;
    setMarkdownContent(stored || ANALYTICS_STARTER_TEMPLATE);
    lastSyncedRef.current = stored;
    editVersionRef.current += 1;
    savedVersionRef.current = editVersionRef.current;
    setIsEditorDirty(false);
    setOutsideChange(null);
    setTimeout(() => {
      isSyncingRef.current = false;
    }, 0);
  }, []);
  useEffect(() => {
    const stored = page?.markdownContent;
    if (example || stored === undefined || loadedPageId !== page?.id) return;
    if (stored === lastSyncedRef.current) return; // unchanged, or our own save
    const hasUnsavedEdits =
      Boolean(autoSaveTimerRef.current) ||
      editVersionRef.current !== savedVersionRef.current;
    if (!hasUnsavedEdits) {
      loadStoredContent(stored);
    } else {
      // Don't overwrite either version: the user decides.
      setOutsideChange(stored);
    }
  }, [
    page?.markdownContent,
    page?.id,
    loadedPageId,
    example,
    loadStoredContent,
  ]);

  const persistMarkdown = useCallback(
    (targetPageId: string, content: string, version: number) => {
      updateAnalyticsPage.mutate(
        {
          connectionId,
          pageId: targetPageId,
          updates: { markdownContent: content },
        },
        {
          onSuccess: () => {
            if (loadedPageIdRef.current !== targetPageId) return;
            if (version >= savedVersionRef.current) {
              savedVersionRef.current = version;
              lastSyncedRef.current = content;
            }
            if (editVersionRef.current === savedVersionRef.current) {
              setIsEditorDirty(false);
            }
          },
        },
      );
    },
    [connectionId, updateAnalyticsPage],
  );

  // ── Auto-save with 1s debounce ────────────────────────────────────────
  const handleMarkdownChange = useCallback(
    (value: string) => {
      // Examples are read-only: never write them to the database.
      if (example) return;
      setMarkdownContent(value);
      if (isSyncingRef.current) return;

      editVersionRef.current += 1;
      const version = editVersionRef.current;
      const targetPageId = pageId;
      setIsEditorDirty(true);
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = setTimeout(() => {
        // Waits while a change made outside Studio is unresolved.
        if (outsideChangeRef.current !== null) return;
        autoSaveTimerRef.current = null;
        persistMarkdown(targetPageId, value, version);
      }, 1000);
    },
    [pageId, persistMarkdown, example],
  );

  // Flush timer when switching pages to prevent cross-page writes
  useEffect(
    () => () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    },
    [pageId],
  );

  // The two ways out of an outside change met with unsaved edits.
  const takeOutsideChange = useCallback(() => {
    if (outsideChange === null) return;
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = null;
    loadStoredContent(outsideChange);
  }, [outsideChange, loadStoredContent]);
  const keepMyEdits = useCallback(() => {
    if (outsideChange === null) return;
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = null;
    setOutsideChange(null);
    editVersionRef.current += 1;
    const version = editVersionRef.current;
    const mine = markdownContentRef.current;
    setIsEditorDirty(true);
    persistMarkdown(pageId, mine, version);
  }, [outsideChange, pageId, persistMarkdown]);

  // ── Query execution ───────────────────────────────────────────────────
  const handleRunAllQueries = useCallback(async () => {
    await runtime.runAll();
  }, [runtime.runAll]);

  // Run a single query (called from a preview badge click)
  const handleRunSingleQuery = useCallback(
    async (queryName: string) => {
      await runtime.runQuery(queryName);
    },
    [runtime.runQuery],
  );

  const getBridgeResults = useCallback(
    (): AnalyticsEditorResultsSummary =>
      summarizePageResults(runtime.snapshot()),
    [runtime.snapshot],
  );

  useEffect(() => {
    runAllQueriesRef.current = handleRunAllQueries;
  }, [handleRunAllQueries]);

  useEffect(() => {
    return registerAnalyticsEditorBridge(
      { connectionId, pageId },
      {
        getContent: () => markdownContentRef.current,
        setContent: (content) => {
          if (example) {
            throw new Error(
              `"${example.title}" is a read-only example. Ask the user to click "Duplicate to my pages" and open the copy first.`,
            );
          }
          handleMarkdownChange(content);
        },
        runQueries: () => runAllQueriesRef.current(),
        getResults: getBridgeResults,
      },
    );
  }, [connectionId, pageId, handleMarkdownChange, getBridgeResults, example]);

  // ── Examples: copy into the user's pages ─────────────────────────────
  const handleDuplicateExample = useCallback(() => {
    if (!example || !connectionId) return;
    setDuplicateConfirmOpen(true);
  }, [example, connectionId]);

  const handleConfirmDuplicateExample = useCallback(() => {
    if (!example || !connectionId) return;
    const slug = example.routePath.split('/').pop() ?? 'example';
    const existing = new Set(pages.map((p) => p.routePath));
    let routePath = `/${slug}`;
    let n = 2;
    while (existing.has(routePath)) {
      routePath = `/${slug}-${n}`;
      n += 1;
    }
    const title = n > 2 ? `${example.title} ${n - 1}` : example.title;
    createAnalyticsPage.mutate(
      {
        connectionId,
        data: {
          title,
          routePath,
          markdownContent: duplicateMarkdown(example, title),
        },
      },
      {
        onSuccess: (newPage: { id: string }) => {
          setDuplicateConfirmOpen(false);
          requestOpenAnalyticsPage(newPage.id);
        },
      },
    );
  }, [example, connectionId, pages, createAnalyticsPage]);

  // ── Monaco editor mount ───────────────────────────────────────────────
  const handleEditorMount = useCallback(
    (
      editor: monaco.editor.IStandaloneCodeEditor,
      monacoInstance: typeof monaco,
    ) => {
      // Clean up any previous provider
      if (completionProviderRef.current) {
        completionProviderRef.current.dispose();
        analyticsCompletionProvider = null;
      }

      // ── Register a single combined completion provider ──────────────
      analyticsCompletionProvider =
        monacoInstance.languages.registerCompletionItemProvider('markdown', {
          triggerCharacters: [' ', '.', '_', '/', '<'],
          provideCompletionItems: (model, position) => {
            const text = model.getValue();
            const offset = model.getOffsetAt(position);
            const before = text.slice(0, offset);
            const word = model.getWordUntilPosition(position);
            const lineContent = model.getLineContent(position.lineNumber);
            const linePrefix = lineContent.slice(0, position.column - 1);

            const range = {
              startLineNumber: position.lineNumber,
              endLineNumber: position.lineNumber,
              startColumn: word.startColumn,
              endColumn: word.endColumn,
            };

            // ── Determine context ────────────────────────────────────
            // Count SQL fence opens vs closes
            const opens = (before.match(/^\s*```sql\s+\w*/gm) || []).length;
            const closes = (before.match(/^\s*```\s*$/gm) || []).length;
            const insideSqlFence = opens > closes;

            // ── Inside SQL fence: SQL completions ────────────────────
            if (insideSqlFence) {
              return {
                suggestions: analyticsCompletionsRef.current.map((c: any) => ({
                  ...c,
                  range,
                })),
              };
            }

            // ── Slash commands (at start of line) ────────────────────
            if (linePrefix.trim() === '/' || linePrefix.startsWith('/')) {
              if (linePrefix.trim() === '/') {
                const slashRange = {
                  startLineNumber: position.lineNumber,
                  endLineNumber: position.lineNumber,
                  startColumn: 1,
                  endColumn: position.column,
                };

                const componentNames = getTier1ComponentNames();
                const slashSuggestions = componentNames.map((name) => {
                  const def = getComponentDefinition(name);
                  const description = def?.description ?? '';
                  const snippetBody =
                    componentSnippets[name] ?? `<${name} data={} />`;
                  return {
                    label: `/${name}`,
                    kind: monacoInstance.languages.CompletionItemKind.Snippet,
                    detail: description,
                    insertText: snippetBody,
                    range: slashRange,
                  };
                });

                return { suggestions: slashSuggestions };
              }
              return { suggestions: [] };
            }

            // ── Inside or near a component tag ───────────────────────
            // Check if we're inside a <ComponentName ... > region
            const tagMatch = lineContent.match(/^\s*<([A-Z][A-Za-z]*)/);
            if (tagMatch) {
              const currentTag = tagMatch[1];

              // If no tag name yet (< followed by nothing), suggest component names
              if (!currentTag || lineContent.trim() === '<') {
                return {
                  suggestions: getAllComponentDefinitions().map((def) => ({
                    label: def.name,
                    kind: monacoInstance.languages.CompletionItemKind.Class,
                    detail: def.description,
                    insertText: `${def.name} data={} />`,
                    range,
                  })),
                };
              }

              // After tag name, suggest attributes
              const def = getComponentDefinition(currentTag);
              if (def && def.schema) {
                // eslint-disable-next-line no-underscore-dangle
                // zod 3 exposes `shape` as an object; older builds as a function.
                const { shape } = def.schema as unknown as {
                  shape?:
                    | Record<string, unknown>
                    | (() => Record<string, unknown>);
                };
                const schemaDef = (
                  typeof shape === 'function' ? shape() : (shape ?? {})
                ) as Record<string, z.ZodTypeAny>;
                const attrKeys = Object.keys(schemaDef);
                return {
                  suggestions: attrKeys.map((attr) => ({
                    label: attr,
                    kind: monacoInstance.languages.CompletionItemKind.Property,
                    // eslint-disable-next-line no-underscore-dangle
                    detail: `${attr} — ${(schemaDef[attr] as z.ZodTypeAny)?._def?.typeName ?? 'string'}`,
                    insertText: `${attr}=""`,
                    range,
                  })),
                };
              }
            }

            // ── General completion: component names after < ──────────
            const lessMatch = linePrefix.match(/<([A-Za-z]*)$/);
            if (lessMatch) {
              const partial = lessMatch[1] ?? '';
              return {
                suggestions: getAllComponentDefinitions()
                  .filter((def) =>
                    def.name.toLowerCase().startsWith(partial.toLowerCase()),
                  )
                  .map((def) => ({
                    label: def.name,
                    kind: monacoInstance.languages.CompletionItemKind.Class,
                    detail: def.description,
                    insertText: `${def.name} data={} />`,
                    range,
                  })),
              };
            }

            return { suggestions: [] };
          },
        });
      completionProviderRef.current = analyticsCompletionProvider;

      // ── Hover provider for component diagnostics ───────────────────
      hoverProviderRef.current?.dispose();
      hoverProviderRef.current = monacoInstance.languages.registerHoverProvider(
        'markdown',
        {
          provideHover: (model, position) => {
            const word = model.getWordAtPosition(position);
            if (!word) return null;
            const lineContent = model.getLineContent(position.lineNumber);

            // Check if the word is a component tag
            const tagMatch = lineContent.match(
              new RegExp(`<(${word.word})(\\s|>|/)`),
            );
            if (tagMatch) {
              const tagName = tagMatch[1];
              const def = getComponentDefinition(tagName);
              if (def) {
                return {
                  contents: [
                    { value: `**\`<${tagName}>\`**` },
                    { value: def.description },
                    { value: `*Category: ${def.category}*` },
                    {
                      value: def.supportsContent
                        ? '*Supports child content*'
                        : '*Self-closing component*',
                    },
                  ],
                };
              }
              return {
                contents: [
                  {
                    value: `**\`<${tagName}>\`** — Unknown component`,
                  },
                  {
                    value:
                      'This component is not registered in the analytics component registry.',
                  },
                ],
              };
            }
            return null;
          },
        },
      );

      editorRef.current = editor;
      setEditorReady(true);

      // Ctrl/Cmd+Shift+Enter → run all queries
      /* eslint-disable no-bitwise */
      const runAllKey =
        monacoInstance.KeyMod.CtrlCmd |
        monacoInstance.KeyMod.Shift |
        monacoInstance.KeyCode.Enter;
      /* eslint-enable no-bitwise */
      editor.addCommand(runAllKey, () => {
        handleRunAllQueries();
      });
    },
    [handleRunAllQueries],
  );

  // The page itself: each block rendered with live data, edited on hover.
  const canvasView = (
    <Canvas
      onHistoryChange={setCanvasHistory}
      onQueriesAdded={(names) => {
        names.forEach((name) => {
          handleRunSingleQuery(name).catch(() => undefined);
        });
      }}
      schemaTables={schemaData?.tables}
      queryRows={queryCache}
      markdown={markdownContent}
      onMarkdownChange={handleMarkdownChange}
      readOnly={Boolean(example) || !editing}
      renderBlock={(blockMarkdown) => (
        <AnalyticsPreviewErrorBoundary>
          <AnalyticsPreview
            markdownContent={blockMarkdown}
            queryCache={queryCache}
            queryStatuses={queryStatuses}
            queryErrors={queryErrors}
            queryDurations={queryDurations}
            onRunQuery={handleRunSingleQuery}
            inputs={runtime.inputs}
            onInputChange={runtime.setInput}
            showWarnings={!example}
            parseDelayMs={0}
          />
        </AnalyticsPreviewErrorBoundary>
      )}
    />
  );

  // ── Render ────────────────────────────────────────────────────────────
  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        flex: 1,
      }}
    >
      {/* ── Toolbar ─────────────────────────────────────────────────── */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          px: 2,
          py: 0.75,
          borderBottom: `1px solid ${theme.palette.divider}`,
          bgcolor: 'background.paper',
          flexShrink: 0,
          position: 'relative',
        }}
      >
        <InsertChart sx={{ fontSize: 18, color: 'primary.main' }} />
        <Typography variant="subtitle2" fontWeight={600} noWrap>
          {page?.title ?? 'Analytics Page'}
        </Typography>

        <Box sx={{ flex: 1 }} />

        {outsideChange !== null ? (
          <Box
            role="alert"
            data-testid="analytics-outside-change"
            sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}
          >
            <Typography variant="caption" color="warning.main" noWrap>
              Changed outside Studio
            </Typography>
            <Button
              size="small"
              variant="outlined"
              color="warning"
              onClick={takeOutsideChange}
              sx={{ height: 26, textTransform: 'none' }}
            >
              Load that version
            </Button>
            <Button
              size="small"
              variant="text"
              onClick={keepMyEdits}
              sx={{ height: 26, textTransform: 'none' }}
            >
              Keep my edits
            </Button>
          </Box>
        ) : (
          isEditorDirty && (
            <Typography variant="caption" color="text.secondary">
              Saving…
            </Typography>
          )
        )}

        {!example && problemCounts.errors + problemCounts.warnings > 0 && (
          <Tooltip
            title={`${problemCounts.errors} error${problemCounts.errors === 1 ? '' : 's'}, ${problemCounts.warnings} warning${problemCounts.warnings === 1 ? '' : 's'}: open the Markdown source`}
          >
            <Button
              size="small"
              variant="outlined"
              color={problemCounts.errors ? 'error' : 'warning'}
              aria-label="Show problems"
              data-testid="analytics-problem-count"
              onClick={openProblems}
              sx={{ minWidth: 0, height: 28, px: 1, fontSize: '0.75rem' }}
            >
              <ProblemCounts
                errors={problemCounts.errors}
                warnings={problemCounts.warnings}
              />
            </Button>
          </Tooltip>
        )}

        <QueryStatusMenu
          markdown={markdownContent}
          statuses={queryStatuses}
          errors={queryErrors}
          durations={queryDurations}
          results={queryCache}
          onRunQuery={handleRunSingleQuery}
        />

        {editing && canvasHistory && (
          <>
            <Tooltip title="Undo (Ctrl+Z)">
              <span>
                <IconButton
                  sx={headerButtonSx}
                  size="small"
                  aria-label="Undo"
                  disabled={!canvasHistory.canUndo}
                  onClick={canvasHistory.undo}
                >
                  <Undo sx={{ fontSize: 18 }} />
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip title="Redo (Ctrl+Shift+Z)">
              <span>
                <IconButton
                  sx={headerButtonSx}
                  size="small"
                  aria-label="Redo"
                  disabled={!canvasHistory.canRedo}
                  onClick={canvasHistory.redo}
                >
                  <Redo sx={{ fontSize: 18 }} />
                </IconButton>
              </span>
            </Tooltip>
          </>
        )}

        {editing && (
          <Tooltip
            title={editorOpen ? 'Hide Markdown source' : 'Show Markdown source'}
          >
            <IconButton
              sx={headerButtonSx}
              size="small"
              aria-label={
                editorOpen ? 'Hide Markdown source' : 'Show Markdown source'
              }
              aria-pressed={editorOpen}
              color={editorOpen ? 'primary' : 'default'}
              onClick={() => setEditorOpen((open) => !open)}
            >
              <Code sx={{ fontSize: 18 }} />
            </IconButton>
          </Tooltip>
        )}

        <Tooltip title="Run all SQL queries (Ctrl+Shift+Enter)">
          <span>
            <IconButton
              sx={headerButtonSx}
              size="small"
              aria-label="Run all SQL queries"
              onClick={handleRunAllQueries}
              disabled={isRunningQueries}
              color={isRunningQueries ? 'primary' : 'default'}
            >
              <PlayArrow sx={{ fontSize: 18 }} />
            </IconButton>
          </span>
        </Tooltip>

        {/* Edit / Done: viewing is the default, editing is an action */}
        {!example && (
          <Tooltip title={editing ? 'Back to preview' : 'Edit this page'}>
            <Button
              size="small"
              variant={editing ? 'contained' : 'outlined'}
              disableElevation
              aria-label={editing ? 'Done editing' : 'Edit page'}
              startIcon={
                editing ? (
                  <Check sx={{ fontSize: 18 }} />
                ) : (
                  <EditIcon sx={{ fontSize: 18 }} />
                )
              }
              onClick={() => {
                if (editing) setEditorOpen(false);
                setEditing(!editing);
              }}
              sx={{
                textTransform: 'none',
                py: 0.25,
                px: 1.25,
                minWidth: 0,
                ml: 0.5,
                fontWeight: 600,
              }}
            >
              {editing ? 'Done' : 'Edit'}
            </Button>
          </Tooltip>
        )}

        {/* An example's Markdown can be read, not edited */}
        {example && (
          <Tooltip
            title={
              editorOpen
                ? 'Hide the Markdown source'
                : 'Show the Markdown behind this dashboard (read-only)'
            }
          >
            <Button
              size="small"
              variant={editorOpen ? 'contained' : 'outlined'}
              disableElevation
              aria-label={editorOpen ? 'Hide Markdown' : 'View Markdown'}
              aria-pressed={editorOpen}
              data-testid="analytics-view-markdown"
              startIcon={<Code sx={{ fontSize: 18 }} />}
              onClick={() => setEditorOpen((open) => !open)}
              sx={{
                textTransform: 'none',
                py: 0.25,
                px: 1.25,
                minWidth: 0,
                ml: 0.5,
                fontWeight: 600,
              }}
            >
              {editorOpen ? 'Hide Markdown' : 'View Markdown'}
            </Button>
          </Tooltip>
        )}

        {/* Site actions live on the connection row of the Pages tree; this
            menu is for examples only. */}
        {example && (
          <Tooltip title="More actions">
            <IconButton
              size="small"
              aria-label="More actions"
              onClick={(event) => setMoreAnchor(event.currentTarget)}
            >
              <MoreHoriz sx={{ fontSize: 18 }} />
            </IconButton>
          </Tooltip>
        )}
        <Menu
          open={Boolean(moreAnchor)}
          anchorEl={moreAnchor}
          onClose={() => setMoreAnchor(null)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        >
          {example && (
            <MenuItem disabled>
              <ListItemText>Example · read-only</ListItemText>
            </MenuItem>
          )}
          {example && (
            <MenuItem
              disabled={!connectionId || createAnalyticsPage.isLoading}
              onClick={() => runFromMenu(handleDuplicateExample)}
            >
              <ListItemIcon>
                <ContentCopy fontSize="small" />
              </ListItemIcon>
              <ListItemText>Duplicate to my pages</ListItemText>
            </MenuItem>
          )}
        </Menu>
      </Box>

      {/* ── Editor + Preview Split ───────────────────────────────────── */}
      <Box
        sx={{ flex: 1, minHeight: 0, position: 'relative', overflow: 'hidden' }}
      >
        {editorOpen ? (
          <SplitPane
            split="vertical"
            sizes={splitSizes}
            onChange={(sizes) =>
              setSplitSizes(sizes as [number | string, number | string])
            }
            sashRender={VerticalSash}
          >
            <Pane minSize={320}>{canvasView}</Pane>

            {/* Markdown source, beside the canvas */}
            <Pane minSize={200}>
              <Box
                sx={{
                  height: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  overflow: 'hidden',
                }}
              >
                {example && (
                  <Box
                    data-testid="analytics-source-read-only"
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 0.75,
                      px: 1.5,
                      py: 0.5,
                      flexShrink: 0,
                      borderBottom: `1px solid ${theme.palette.divider}`,
                      bgcolor: 'action.hover',
                    }}
                  >
                    <LockOutlined
                      sx={{ fontSize: 14, color: 'text.secondary' }}
                    />
                    <Typography variant="caption" color="text.secondary">
                      Read-only. Duplicate to my pages to edit a copy.
                    </Typography>
                  </Box>
                )}
                <Box
                  ref={editorBoxRef}
                  sx={{ flex: 1, minHeight: 0, overflow: 'hidden' }}
                >
                  <MonacoEditor
                    height="100%"
                    width="100%"
                    language="markdown"
                    theme={isDarkMode ? 'vs-dark' : 'light'}
                    value={markdownContent}
                    onChange={(val) => handleMarkdownChange(val ?? '')}
                    options={{
                      readOnly: Boolean(example) || !editing,
                      domReadOnly: Boolean(example) || !editing,
                      fontSize: 13,
                      minimap: { enabled: false },
                      lineNumbers: 'on',
                      wordWrap: 'on',
                      scrollBeyondLastLine: false,
                      automaticLayout: true,
                      occurrencesHighlight: 'off',
                      fixedOverflowWidgets: true,
                      padding: { top: 12 },
                    }}
                    onMount={handleEditorMount}
                  />
                </Box>
                {!example && (
                  <ProblemsPanel
                    diagnostics={diagnostics}
                    open={problemsOpen}
                    onToggle={() => setProblemsOpen((open) => !open)}
                    onSelect={revealProblem}
                  />
                )}
              </Box>
            </Pane>
          </SplitPane>
        ) : (
          canvasView
        )}
      </Box>

      <DuplicateExampleNoticeDialog
        open={duplicateConfirmOpen && Boolean(example)}
        exampleTitle={example?.title ?? ''}
        isSubmitting={createAnalyticsPage.isLoading}
        onCancel={() => setDuplicateConfirmOpen(false)}
        onConfirm={handleConfirmDuplicateExample}
      />
    </Box>
  );
};
