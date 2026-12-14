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
  Divider,
  Typography,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Tooltip,
  ToggleButton,
  ToggleButtonGroup,
  useTheme,
} from '@mui/material';
import {
  Code,
  ContentCopy,
  Edit as EditIcon,
  DeleteOutline,
  FolderOpen as FolderOpenIcon,
  InsertChart,
  Language as LanguageIcon,
  MoreHoriz,
  OpenInBrowser as OpenInBrowserIcon,
  PlayArrow,
  Redo,
  Undo,
  Visibility as VisibilityIcon,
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
import { useStaticSiteActions } from './StaticSiteActions';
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
const ANALYTICS_BRIDGE_MAX_PREVIEW_ROWS = 5;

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
  // The canvas is the page. The Markdown source opens beside it on request.
  const [splitSizes, setSplitSizes] = useState<
    [number | string, number | string]
  >(['65%', '35%']);
  const [editorOpen, setEditorOpen] = useState(false);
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
  const siteActions = useStaticSiteActions({
    connectionId,
    pageCount: pages.length,
  });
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
      setIsEditorDirty(false);
      setTimeout(() => {
        isSyncingRef.current = false;
      }, 0);
    }
  }, [page?.id]);

  // ── Auto-save with 1s debounce ────────────────────────────────────────
  const handleMarkdownChange = useCallback(
    (value: string) => {
      // Examples are read-only: never write them to the database.
      if (example) return;
      setMarkdownContent(value);
      if (isSyncingRef.current) return;

      setIsEditorDirty(true);
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = setTimeout(() => {
        updateAnalyticsPage.mutate({
          connectionId,
          pageId,
          updates: { markdownContent: value },
        });
        setIsEditorDirty(false);
      }, 1000);
    },
    [connectionId, pageId, updateAnalyticsPage, example],
  );

  // Flush timer when switching pages to prevent cross-page writes
  useEffect(
    () => () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    },
    [pageId],
  );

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

  const getBridgeResults = useCallback((): AnalyticsEditorResultsSummary => {
    const current = runtime.snapshot();
    const results = Object.fromEntries(
      Object.entries(current.results).map(([queryName, rows]) => {
        const safeRows = Array.isArray(rows) ? rows : [];
        const firstRow = safeRows[0];
        const columns =
          firstRow && typeof firstRow === 'object' ? Object.keys(firstRow) : [];

        return [
          queryName,
          {
            rowCount: safeRows.length,
            columns,
            rowsPreview: safeRows.slice(0, ANALYTICS_BRIDGE_MAX_PREVIEW_ROWS),
          },
        ];
      }),
    );

    return {
      statuses: current.statuses,
      errors: current.errors,
      durations: current.durations,
      results,
    };
  }, [runtime.snapshot]);

  useEffect(() => {
    runAllQueriesRef.current = handleRunAllQueries;
  }, [handleRunAllQueries]);

  useEffect(() => {
    return registerAnalyticsEditorBridge({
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
    });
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
                const schemaDef =
                  (def.schema as z.ZodObject<any>).shape?.() ?? {};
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

        {!example && (
          <Box
            sx={{
              position: 'absolute',
              left: '50%',
              top: '50%',
              transform: 'translate(-50%, -50%)',
            }}
          >
            <ToggleButtonGroup
              size="small"
              exclusive
              aria-label="Page mode"
              value={editing ? 'edit' : 'preview'}
              onChange={(_event, value: 'edit' | 'preview' | null) => {
                if (value === null) return;
                if (value === 'preview') setEditorOpen(false);
                setEditing(value === 'edit');
              }}
              sx={{
                '& .MuiToggleButton-root': {
                  textTransform: 'none',
                  py: 0.25,
                  px: 1.25,
                  gap: 0.5,
                },
              }}
            >
              <ToggleButton
                value="preview"
                aria-label="Preview"
                title="Preview"
              >
                <VisibilityIcon sx={{ fontSize: 18 }} />
              </ToggleButton>
              <ToggleButton value="edit" aria-label="Edit" title="Edit">
                <EditIcon sx={{ fontSize: 18 }} />
              </ToggleButton>
            </ToggleButtonGroup>
          </Box>
        )}

        <Box sx={{ flex: 1 }} />

        {isEditorDirty && (
          <Typography variant="caption" color="text.secondary">
            Saving…
          </Typography>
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

        {siteActions.progress}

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

        <Tooltip title="More actions">
          <IconButton
            size="small"
            aria-label="More actions"
            onClick={(event) => setMoreAnchor(event.currentTarget)}
          >
            <MoreHoriz sx={{ fontSize: 18 }} />
          </IconButton>
        </Tooltip>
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
          {example && <Divider />}
          <MenuItem
            disabled={!siteActions.canBuild}
            onClick={() => runFromMenu(siteActions.openBuild)}
          >
            <ListItemIcon>
              <LanguageIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText>Build static site</ListItemText>
          </MenuItem>
          <MenuItem
            disabled={!siteActions.hasBuild}
            onClick={() => runFromMenu(siteActions.openFolder)}
          >
            <ListItemIcon>
              <FolderOpenIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText>Open site folder</ListItemText>
          </MenuItem>

          <MenuItem
            disabled={!siteActions.hasBuild}
            onClick={() => runFromMenu(siteActions.openPreview)}
          >
            <ListItemIcon>
              <OpenInBrowserIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText>Preview site in browser</ListItemText>
          </MenuItem>

          <MenuItem
            sx={{ color: 'error.main' }}
            disabled={!siteActions.hasBuild}
            onClick={() => runFromMenu(siteActions.openDelete)}
          >
            <ListItemIcon sx={{ color: 'inherit' }}>
              <DeleteOutline fontSize="small" />
            </ListItemIcon>
            <ListItemText>Delete build</ListItemText>
          </MenuItem>
        </Menu>
        {siteActions.dialogs}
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
                ref={editorBoxRef}
                sx={{ height: '100%', overflow: 'hidden' }}
              >
                <MonacoEditor
                  height="100%"
                  width="100%"
                  language="markdown"
                  theme={isDarkMode ? 'vs-dark' : 'light'}
                  value={markdownContent}
                  onChange={(val) => handleMarkdownChange(val ?? '')}
                  options={{
                    readOnly: Boolean(example),
                    domReadOnly: Boolean(example),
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
