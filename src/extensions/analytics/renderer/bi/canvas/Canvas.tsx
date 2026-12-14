/**
 * Canvas view of an Analytics page (Plan 100).
 *
 * The canvas is the page: each top-level block shows its rendered result. Edit
 * controls (drag handle, move, edit, delete) appear on hover or keyboard focus.
 * New blocks come from the element panel: drag an element onto the canvas to
 * place it, or click it to add it at the end. A blue line shows where a drop
 * lands, between blocks or inside a section. Every change is a text edit on
 * the page's Markdown, which stays the single source of truth; the canvas holds
 * no layout state of its own, only the undo and redo history of its edits.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Chip,
  IconButton,
  Stack,
  Tab,
  Tabs,
  Tooltip,
  Typography,
} from '@mui/material';
import {
  ArrowDownward,
  ArrowUpward,
  DeleteOutline,
  DragIndicator,
  Edit,
} from '@mui/icons-material';
import {
  appendBlock,
  insertBlock,
  insertInside,
  moveBlock,
  moveBlockInside,
  moveComponent,
  propValueFor,
  removeBlock,
  removeComponentAt,
  serializeProp,
  setComponentProp,
  sqlBlock,
  topLevelBlocks,
  getBlockText,
  setBlockText,
} from '../../../shared/analyticsBi/canvas/blocks';
import { parsePage } from '../../../shared/analyticsBi/parser';
import type {
  ComponentNode,
  PageNode,
  RawProp,
} from '../../../shared/analyticsBi/types';
import { getComponentSpec } from '../../../shared/analyticsBi/specs';
import {
  PropEditorDialog,
  type ChildSectionItem,
  type ChildSectionsConfig,
  type NewQuery,
  type PropDraft,
  type SchemaTableInfo,
} from './PropEditorDialog';
import { CanvasEditContext } from './CanvasEditContext';
import { PaletteThumbnail } from './PaletteThumbnail';

/** Undo and redo state of the canvas, for the page header to show. */
export interface CanvasHistoryState {
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
}

export interface CanvasProps {
  markdown: string;
  onMarkdownChange: (next: string) => void;
  /** Renders one block's Markdown with the page's live data. */
  renderBlock: (blockMarkdown: string) => React.ReactNode;
  /** Example pages: show the rendered blocks only, with no edit controls or panel. */
  readOnly?: boolean;
  /** Called whenever undo or redo availability changes. */
  onHistoryChange?: (state: CanvasHistoryState) => void;
  /** Tables of the connection's schema, for the edit dialog's dropdowns. */
  schemaTables?: SchemaTableInfo[];
  /** Rows of each query's last run, so column dropdowns match the results. */
  queryRows?: Record<string, unknown>;
  /** Called with the names of SQL blocks the canvas has just added, so the page can run them. */
  onQueriesAdded?: (names: string[]) => void;
}

type PaletteTab = 'charts' | 'layout';

interface PaletteItem {
  label: string;
  tab: PaletteTab;
  hint: string;
  /** Needs a SQL block to read from. */
  needsData: boolean;
  snippet: (dataName: string) => string;
}

/** Containers are not configured right after they are dropped. */
const NO_EDITOR_AFTER_DROP = new Set([
  'Row',
  'Grid',
  'Stack',
  'Box',
  'Tabs',
  'Accordion',
  'Divider',
]);

/** The component whose opening tag is on `line` (1-based), at any depth. */
function findComponentAt(
  nodes: PageNode[],
  line: number,
): ComponentNode | null {
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    if (node.type === 'component' && node.line === line) return node;
    const { children } = node as { children?: PageNode[] };
    if (Array.isArray(children)) {
      const found = findComponentAt(children, line);
      if (found) return found;
    }
  }
  return null;
}

/**
 * 1-based line of the element just inserted: the first new line that matches the
 * opening line of its snippet. Null when it cannot be found.
 */
function insertedLine(
  before: string,
  after: string,
  snippet: string,
): number | null {
  const opening = snippet.trim().split('\n')[0].trim();
  const oldLines = before.split('\n');
  const newLines = after.split('\n');
  let common = 0;
  while (
    common < oldLines.length &&
    common < newLines.length &&
    oldLines[common] === newLines[common]
  ) {
    common += 1;
  }
  for (let i = common; i < newLines.length; i += 1) {
    if (newLines[i].trim() === opening) return i + 1;
  }
  return null;
}

/**
 * Insertion index for a pointer over empty canvas space, such as the gap between
 * two blocks: before the first block whose middle lies below the pointer.
 */
function insertIndexAt(
  container: HTMLElement,
  clientY: number,
  fallback: number,
): number {
  const items = Array.from(container.children).filter(
    (el): el is HTMLElement =>
      el.getAttribute('data-testid') === 'canvas-block',
  );
  for (let i = 0; i < items.length; i += 1) {
    const rect = items[i].getBoundingClientRect();
    if (clientY < rect.top + rect.height / 2) {
      return Number(items[i].dataset.blockIndex);
    }
  }
  return fallback;
}

const CHART_ITEMS: PaletteItem[] = [
  'BarChart',
  'LineChart',
  'AreaChart',
  'PieChart',
  'DonutChart',
  'ScatterPlot',
].map((tag) => ({
  label: tag.replace(/([a-z])([A-Z])/g, '$1 $2'),
  tab: 'charts' as const,
  hint: 'Chart from a data query',
  needsData: true,
  snippet: (d: string) => `<${tag} data={${d}} />`,
}));

const PALETTE_ITEMS: PaletteItem[] = [
  ...CHART_ITEMS,
  {
    label: 'Value',
    tab: 'charts',
    hint: 'One formatted value, can sit in a sentence',
    needsData: true,
    snippet: (d) => `<Value data={${d}} />`,
  },
  {
    label: 'Big value',
    tab: 'charts',
    hint: 'One headline number',
    needsData: true,
    snippet: (d) => `<BigValue data={${d}} />`,
  },
  {
    label: 'Delta',
    tab: 'charts',
    hint: 'Value with change',
    needsData: true,
    snippet: (d) => `<Delta data={${d}} />`,
  },
  {
    label: 'Data table',
    tab: 'charts',
    hint: 'Rows from a data query',
    needsData: true,
    snippet: (d) => `<DataTable data={${d}} />`,
  },
  {
    label: 'Row',
    tab: 'layout',
    hint: 'Columns on a 12-column grid',
    needsData: false,
    snippet: () =>
      '<Row>\n  <Col span={12}>\n    Text or a component goes here.\n  </Col>\n</Row>',
  },
  {
    label: 'Header',
    tab: 'layout',
    hint: 'Section title',
    needsData: false,
    snippet: () => '<Header title="New section" level={2} />',
  },
  {
    label: 'Divider',
    tab: 'layout',
    hint: 'Horizontal rule',
    needsData: false,
    snippet: () => '<Divider />',
  },
  {
    label: 'Markdown block',
    tab: 'layout',
    hint: 'Written note for readers',
    needsData: false,
    snippet: () => '<Markdown>Write a note for readers.</Markdown>',
  },
  {
    label: 'Grid',
    tab: 'layout',
    hint: 'Children side by side in equal columns',
    needsData: false,
    snippet: () => '<Grid cols={2}>\n  Content goes here.\n</Grid>',
  },
  {
    label: 'Stack',
    tab: 'layout',
    hint: 'Children in a row or column',
    needsData: false,
    snippet: () =>
      '<Stack direction="column" spacing={2}>\n  Content goes here.\n</Stack>',
  },
  {
    label: 'Box',
    tab: 'layout',
    hint: 'Padded container',
    needsData: false,
    snippet: () => '<Box p={2}>\n  Content goes here.\n</Box>',
  },
  {
    label: 'Tabs',
    tab: 'layout',
    hint: 'Tabbed sections',
    needsData: false,
    snippet: () =>
      '<Tabs>\n  <Tab label="Tab 1">\n    Content goes here.\n  </Tab>\n</Tabs>',
  },
  {
    label: 'Accordion',
    tab: 'layout',
    hint: 'Collapsible sections',
    needsData: false,
    snippet: () =>
      '<Accordion>\n  <AccordionItem title="Section">\n    Content goes here.\n  </AccordionItem>\n</Accordion>',
  },
  {
    label: 'Alert',
    tab: 'layout',
    hint: 'Colored callout',
    needsData: false,
    snippet: () => '<Alert status="info">\n  Text for readers.\n</Alert>',
  },
  {
    label: 'Details',
    tab: 'layout',
    hint: 'Collapsible text',
    needsData: false,
    snippet: () => '<Details title="More">\n  Text for readers.\n</Details>',
  },
];

const PALETTE_MIME = 'application/x-rosetta-bi-element';
const DEFAULT_DATA_QUERY = 'SELECT 1 AS value';
const CONTAINER_TAGS = new Set([
  'Row',
  'Grid',
  'Stack',
  'Box',
  'Tabs',
  'Accordion',
]);

function nodeReferencesQuery(nodes: PageNode[], queryName: string): boolean {
  const identRe = new RegExp(`\\b${queryName}\\b`);
  const exprRe = new RegExp(`\\{[^}]*\\b${queryName}\\b[^}]*\\}`);
  return nodes.some((node) => {
    if (node.type === 'component') {
      const propHit = node.props.some((p) => {
        if (p.name === 'data') {
          if (p.value.kind === 'string')
            return p.value.value.trim() === queryName;
          if (p.value.kind === 'expr') return identRe.test(p.value.source);
        }
        return p.value.kind === 'expr' && identRe.test(p.value.source);
      });
      return propHit || nodeReferencesQuery(node.children, queryName);
    }
    if (node.type === 'markdown') {
      return exprRe.test(node.source);
    }
    if (node.type === 'if') {
      return node.branches.some(
        (b) =>
          (b.condition ? identRe.test(b.condition) : false) ||
          nodeReferencesQuery(b.children, queryName),
      );
    }
    if (node.type === 'each') {
      return (
        identRe.test(node.expr) || nodeReferencesQuery(node.children, queryName)
      );
    }
    return false;
  });
}

/**
 * Removes the placeholder `data` query a new chart starts with once nothing
 * on the page refers to it any more (for example after the chart was pointed
 * at a real query), so it does not pile up as a stray "1 query".
 */
export function dropUnusedPlaceholderQuery(text: string): string {
  const blocks = topLevelBlocks(text);
  const { nodes } = parsePage(text);
  const idx = blocks.findIndex((b) => {
    if (b.kind !== 'sql') return false;
    const n = nodes.find((x) => x.type === 'sql' && x.lineStart === b.line);
    return (
      !!n &&
      n.type === 'sql' &&
      n.name === 'data' &&
      n.sql.trim() === DEFAULT_DATA_QUERY
    );
  });
  if (idx < 0) return text;
  const without = removeBlock(text, idx);
  const used = nodeReferencesQuery(parsePage(without).nodes, 'data');
  return used ? text : without;
}
const HISTORY_LIMIT = 100;

interface History {
  past: string[];
  future: string[];
  /** The Markdown the last change left, to spot changes made elsewhere. */
  expected: string;
}

export const Canvas: React.FC<CanvasProps> = ({
  markdown,
  onMarkdownChange,
  renderBlock,
  readOnly = false,
  onHistoryChange,
  schemaTables,
  queryRows,
  onQueriesAdded,
}) => {
  const lines = useMemo(() => markdown.split('\n'), [markdown]);
  const blocks = useMemo(() => topLevelBlocks(markdown), [markdown]);
  const parsed = useMemo(() => parsePage(markdown), [markdown]);
  const pageQueries = useMemo(
    () =>
      parsed.nodes.flatMap((n) =>
        n.type === 'sql' ? [{ name: n.name, sql: n.sql }] : [],
      ),
    [parsed],
  );

  // Every SQL block stays in scope, so charts on any block can read its data.
  const sqlText = useMemo(
    () =>
      blocks
        .filter((b) => b.kind === 'sql')
        .map((b) => lines.slice(b.startLine, b.endLine).join('\n'))
        .join('\n\n'),
    [blocks, lines],
  );

  const [dragFrom, setDragFrom] = useState<number | null>(null);
  /** Insertion point for a top-level drop: before block `dropAt` (blocks.length: at the end). */
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [paletteDrag, setPaletteDrag] = useState<PaletteItem | null>(null);
  /** A nested element being moved: its line in the page and its tag. */
  const [moveFrom, setMoveFrom] = useState<{
    line: number;
    tag: string;
  } | null>(null);
  const [paletteTab, setPaletteTab] = useState<PaletteTab>('layout');
  const [editing, setEditing] = useState<{
    line: number;
    tag: string;
    props: RawProp[];
    revertTo?: string;
    revertFuture?: string[];
  } | null>(null);
  const editingOpenRef = useRef(false);
  editingOpenRef.current = editing !== null;
  const announceTimerRef = useRef<number | null>(null);

  // Undo and redo. Every edit made on the canvas goes through `commit`, so the
  // history holds the page as it was before each change. Edits made elsewhere
  // (the Markdown editor) start a fresh history, so undo never rolls them back.
  const history = useRef<History>({ past: [], future: [], expected: markdown });
  const [, setHistoryVersion] = useState(0);

  useEffect(() => {
    if (markdown !== history.current.expected) {
      history.current = { past: [], future: [], expected: markdown };
      setHistoryVersion((v) => v + 1);
      // An external edit superseded any pending insertion; don't revert over it.
      setEditing((prev) =>
        prev?.revertTo !== undefined
          ? { line: prev.line, tag: prev.tag, props: prev.props }
          : prev,
      );
    }
  }, [markdown]);

  const commit = (next: string) => {
    if (next === markdown) return;
    const h = history.current;
    h.past = [...h.past.slice(-(HISTORY_LIMIT - 1)), markdown];
    h.future = [];
    h.expected = next;
    setHistoryVersion((v) => v + 1);
    onMarkdownChange(next);
  };

  const undo = () => {
    const h = history.current;
    const previous = h.past[h.past.length - 1];
    if (previous === undefined) return;
    h.past = h.past.slice(0, -1);
    h.future = [markdown, ...h.future];
    h.expected = previous;
    setHistoryVersion((v) => v + 1);
    onMarkdownChange(previous);
  };

  const redo = () => {
    const h = history.current;
    const next = h.future[0];
    if (next === undefined) return;
    h.future = h.future.slice(1);
    h.past = [...h.past, markdown];
    h.expected = next;
    setHistoryVersion((v) => v + 1);
    onMarkdownChange(next);
  };

  // Keyboard shortcuts follow the latest undo and redo without re-binding.
  const historyActions = useRef({ undo, redo });
  historyActions.current = { undo, redo };
  useEffect(() => {
    if (readOnly) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      // Text fields, dialogs and the Markdown editor keep their own undo.
      if (
        editingOpenRef.current ||
        target?.closest?.(
          'input, textarea, select, [contenteditable="true"], [role="dialog"], .monaco-editor',
        )
      ) {
        return;
      }
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        historyActions.current.undo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        historyActions.current.redo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [readOnly]);

  const canUndo = history.current.past.length > 0;
  const canRedo = history.current.future.length > 0;

  // The page header shows undo and redo, so it follows this state.
  useEffect(() => {
    onHistoryChange?.({
      canUndo,
      canRedo,
      undo: () => historyActions.current.undo(),
      redo: () => historyActions.current.redo(),
    });
  }, [canUndo, canRedo, onHistoryChange]);

  /** Tells the page about new queries once the new Markdown has been rendered. */
  const announceQueries = (names: string[]) => {
    if (announceTimerRef.current !== null) {
      window.clearTimeout(announceTimerRef.current);
      announceTimerRef.current = null;
    }
    if (names.length > 0 && onQueriesAdded) {
      announceTimerRef.current = window.setTimeout(() => {
        announceTimerRef.current = null;
        onQueriesAdded(names);
      }, 100);
    }
  };

  useEffect(
    () => () => {
      if (announceTimerRef.current !== null) {
        window.clearTimeout(announceTimerRef.current);
      }
    },
    [],
  );

  const dragging =
    paletteDrag !== null || moveFrom !== null || dragFrom !== null;

  const firstDataName = (): { name: string; text: string } => {
    const sql = parsed.nodes.find((n) => n.type === 'sql');
    if (sql && sql.type === 'sql') return { name: sql.name, text: '' };
    return { name: 'data', text: sqlBlock('data', DEFAULT_DATA_QUERY) };
  };

  /** Opens the edit dialog for the element a drop or click has just placed. */
  const openEditorForNew = (
    before: string,
    after: string,
    snippet: string,
    prevFuture: string[],
  ) => {
    const line = insertedLine(before, after, snippet);
    if (line === null) return;
    const node = findComponentAt(parsePage(after).nodes, line);
    if (!node || NO_EDITOR_AFTER_DROP.has(node.tag)) return;
    const spec = getComponentSpec(node.tag);
    if (!spec || (spec.props.length === 0 && node.tag !== 'Markdown')) return;
    setEditing({
      line,
      tag: node.tag,
      props: node.props,
      revertTo: before,
      revertFuture: prevFuture,
    });
  };

  const cancelEdit = () => {
    if (announceTimerRef.current !== null) {
      window.clearTimeout(announceTimerRef.current);
      announceTimerRef.current = null;
    }
    if (editing?.revertTo !== undefined) {
      const { revertTo, revertFuture } = editing;
      const h = history.current;
      if (h.past[h.past.length - 1] === revertTo) {
        h.past = h.past.slice(0, -1);
      }
      if (revertFuture !== undefined) {
        h.future = revertFuture;
      }
      h.expected = revertTo;
      setHistoryVersion((v) => v + 1);
      onMarkdownChange(revertTo);
    }
    setEditing(null);
  };

  /** Places an element before the block at `index` (past the end: at the end). */
  const insertItem = (item: PaletteItem, index: number) => {
    const prevFuture = history.current.future;
    const data = item.needsData ? firstDataName() : undefined;
    let next = markdown;
    if (data?.text) next = appendBlock(next, data.text);
    const snippet = item.snippet(data?.name ?? '');
    next = insertBlock(next, index, snippet);
    commit(next);
    if (data?.text) announceQueries([data.name]);
    openEditorForNew(markdown, next, snippet, prevFuture);
  };

  /** Places an element inside the container opening on `parentLine`. */
  const insertItemInside = (
    item: PaletteItem,
    parentLine: number,
    parentTag: string,
    beforeLine: number | null,
  ) => {
    const prevFuture = history.current.future;
    const data = item.needsData ? firstDataName() : undefined;
    const snippet = item.snippet(data?.name ?? '');
    const placed = insertInside(
      markdown,
      parentLine,
      parentTag,
      beforeLine,
      snippet,
    );
    if (placed === markdown) return;
    const next = data?.text ? appendBlock(placed, data.text) : placed;
    commit(next);
    if (data?.text) announceQueries([data.name]);
    openEditorForNew(markdown, next, snippet, prevFuture);
  };

  /** Extracts editable child Tab / AccordionItem entries for the edit dialog. */
  const childSectionsFor = (
    node: ComponentNode | null,
  ): ChildSectionsConfig | undefined => {
    if (!node) return undefined;
    if (node.tag !== 'Tabs' && node.tag !== 'Accordion') return undefined;
    const childTag = node.tag === 'Tabs' ? 'Tab' : 'AccordionItem';
    const labelProp = node.tag === 'Tabs' ? 'label' : 'title';
    const itemLabel = node.tag === 'Tabs' ? 'Tab' : 'Section';
    const items: ChildSectionItem[] = node.children
      .filter(
        (c): c is ComponentNode => c.type === 'component' && c.tag === childTag,
      )
      .map((child, i) => {
        const prop = child.props.find((p) => p.name === labelProp);
        const label =
          prop?.value.kind === 'string'
            ? prop.value.value
            : `${itemLabel} ${i + 1}`;
        return { line: child.line, label };
      });
    return {
      heading: node.tag === 'Tabs' ? 'Tabs' : 'Sections',
      itemLabel,
      items,
    };
  };

  /** Saves the edit dialog's changes to the component whose tag starts on `line`. */
  const applyChanges = (
    line: number,
    tag: string,
    changes: Record<string, PropDraft>,
    newQueries: NewQuery[],
    body?: string,
    nextSections?: ChildSectionItem[],
  ) => {
    let base = markdown;
    if (nextSections && (tag === 'Tabs' || tag === 'Accordion')) {
      const childTag = tag === 'Tabs' ? 'Tab' : 'AccordionItem';
      const labelProp = tag === 'Tabs' ? 'label' : 'title';
      const itemLabel = tag === 'Tabs' ? 'Tab' : 'Section';
      const existing =
        childSectionsFor(findComponentAt(parsed.nodes, line))?.items ?? [];
      // Apply deletions and renames from bottom to top so earlier line numbers stay valid.
      const byLine = new Map(
        nextSections
          .filter(
            (s): s is ChildSectionItem & { line: number } =>
              s.line !== undefined,
          )
          .map((s) => [s.line, s]),
      );
      const sortedExisting = [...existing].sort(
        (a, b) => (b.line ?? 0) - (a.line ?? 0),
      );
      sortedExisting.forEach((orig, idx) => {
        if (orig.line === undefined) return;
        const kept = byLine.get(orig.line);
        if (!kept) {
          base = removeComponentAt(base, orig.line, childTag);
        } else {
          const nextLabel = kept.label.trim() || `${itemLabel} ${idx + 1}`;
          if (nextLabel !== orig.label) {
            base = setComponentProp(base, orig.line, labelProp, {
              kind: 'string',
              value: nextLabel,
            });
          }
        }
      });
      nextSections.forEach((item, idx) => {
        if (item.line !== undefined) return;
        const nextLabel = item.label.trim() || `${itemLabel} ${idx + 1}`;
        const attr = serializeProp(labelProp, {
          kind: 'string',
          value: nextLabel,
        });
        const snippet = `<${childTag} ${attr}>\n  Content goes here.\n</${childTag}>`;
        base = insertInside(base, line, tag, null, snippet);
      });
    }
    const withProps = Object.entries(changes).reduce((text, [name, raw]) => {
      const value = raw === '' ? undefined : propValueFor(tag, name, raw);
      return setComponentProp(text, line, name, value);
    }, base);
    // The text inside the tag goes in before the queries, for the same reason.
    const edited =
      body === undefined ? withProps : setBlockText(withProps, line, body);
    // Queries go in last, so the line numbers used above stay valid.
    const withQueries = newQueries.reduce(
      (text, q) => appendBlock(text, sqlBlock(q.name, q.sql)),
      edited,
    );
    const next =
      'data' in changes ? dropUnusedPlaceholderQuery(withQueries) : withQueries;
    commit(next);
    announceQueries(newQueries.map((q) => q.name));
  };

  const endDrag = () => {
    setDragFrom(null);
    setDropAt(null);
    setPaletteDrag(null);
    setMoveFrom(null);
  };

  /**
   * Drops a block being reordered, or a palette element, at insertion point
   * `insertAt`: the block at that index moves down past the dragged block.
   */
  const dropOn = (insertAt: number) => {
    if (!readOnly) {
      if (dragFrom !== null) {
        // Removing the dragged block shifts later positions up by one.
        const to = insertAt > dragFrom ? insertAt - 1 : insertAt;
        commit(moveBlock(markdown, dragFrom, to));
      } else if (paletteDrag) {
        insertItem(paletteDrag, insertAt);
      }
    }
    endDrag();
  };

  const openEditor = (index: number) => {
    const node = parsed.nodes[index];
    if (node?.type !== 'component') return;
    const component = node as ComponentNode;
    setEditing({
      line: blocks[index].line,
      tag: component.tag,
      props: component.props,
    });
  };

  // Lines of SQL text placed before each block when it is rendered (see below).
  const prefixLines = sqlText ? sqlText.split('\n').length + 1 : 0;

  /** Lets nested elements in a block open the dialog, delete, move or take drops. */
  const nestedEditFor = (block: (typeof blocks)[number]) => ({
    lineOffset: block.startLine - prefixLines,
    rootLine: block.line,
    dragging,
    movingLine:
      moveFrom?.line ??
      (dragFrom !== null ? (blocks[dragFrom]?.line ?? null) : null),
    onEdit: (line: number, tag: string, props: RawProp[]) =>
      setEditing({ line, tag, props }),
    onRemove: (line: number, tag: string) =>
      commit(removeComponentAt(markdown, line, tag)),
    startMove: (line: number, tag: string) => setMoveFrom({ line, tag }),
    endMove: () => setMoveFrom(null),
    resizeColumn: (line: number, span: number) =>
      commit(
        setComponentProp(
          markdown,
          line,
          'span',
          propValueFor('Col', 'span', String(span)),
        ),
      ),
    clearDropAt: () => setDropAt(null),
    dropInside: (
      parentLine: number,
      parentTag: string,
      beforeLine: number | null,
    ) => {
      if (moveFrom) {
        commit(
          moveComponent(
            markdown,
            moveFrom.line,
            moveFrom.tag,
            parentLine,
            parentTag,
            beforeLine,
          ),
        );
        endDrag();
      } else if (dragFrom !== null) {
        const dragged = blocks[dragFrom];
        if (dragged) {
          if (dragged.kind === 'component' && dragged.tag) {
            commit(
              moveComponent(
                markdown,
                dragged.line,
                dragged.tag,
                parentLine,
                parentTag,
                beforeLine,
              ),
            );
          } else {
            commit(
              moveBlockInside(
                markdown,
                dragFrom,
                parentLine,
                parentTag,
                beforeLine,
              ),
            );
          }
        }
        endDrag();
      } else if (paletteDrag) {
        insertItemInside(paletteDrag, parentLine, parentTag, beforeLine);
        endDrag();
      }
    },
  });

  const visibleItems = PALETTE_ITEMS.filter((item) => item.tab === paletteTab);

  /** Index of the nearest block the canvas shows (not a data query), or -1. */
  const neighbourOf = (index: number, step: -1 | 1): number => {
    for (let i = index + step; i >= 0 && i < blocks.length; i += step) {
      if (blocks[i].kind !== 'sql') return i;
    }
    return -1;
  };

  /**
   * The block a drop line is drawn above: the first shown block at or after
   * the insertion point, or -1 for the end. Null when no line is needed.
   */
  const lineAbove = ((): number | null => {
    if (dropAt === null || readOnly) return null;
    // Dropping a block where it already is changes nothing, so no line.
    if (dragFrom !== null && (dropAt === dragFrom || dropAt === dragFrom + 1)) {
      return null;
    }
    for (let i = dropAt; i < blocks.length; i += 1) {
      if (blocks[i].kind !== 'sql') return i;
    }
    return -1;
  })();

  const dropLine = (
    <Box
      data-testid="canvas-drop-line"
      sx={{
        height: 3,
        borderRadius: 2,
        bgcolor: 'primary.main',
        pointerEvents: 'none',
        flexShrink: 0,
      }}
    />
  );

  return (
    <Box
      sx={{
        display: 'flex',
        height: '100%',
        minHeight: 0,
        bgcolor: 'background.paper',
      }}
    >
      {!readOnly && (
        <Box
          data-testid="bi-element-panel"
          sx={{
            width: 240,
            flexShrink: 0,
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            borderRight: 1,
            borderColor: 'divider',
            bgcolor: 'background.paper',
          }}
        >
          <Tabs
            value={paletteTab}
            onChange={(_e, value: PaletteTab) => setPaletteTab(value)}
            variant="fullWidth"
            sx={{ minHeight: 36, borderBottom: 1, borderColor: 'divider' }}
          >
            <Tab
              label="Layout"
              value="layout"
              sx={{ minHeight: 36, textTransform: 'none', fontSize: '0.8rem' }}
            />
            <Tab
              label="Charts"
              value="charts"
              sx={{ minHeight: 36, textTransform: 'none', fontSize: '0.8rem' }}
            />
          </Tabs>
          <Stack spacing={1} sx={{ p: 1.5, overflow: 'auto', minHeight: 0 }}>
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}
            >
              <DragIndicator sx={{ fontSize: 16 }} />
              Drag to place, or click to add.
            </Typography>
            {visibleItems.map((item) => (
              <Box
                key={item.label}
                role="button"
                tabIndex={0}
                draggable
                data-testid="bi-element-item"
                aria-label={`Add ${item.label}`}
                onClick={() => insertItem(item, blocks.length)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    insertItem(item, blocks.length);
                  }
                }}
                onDragStart={(e) => {
                  setPaletteDrag(item);
                  e.dataTransfer.effectAllowed = 'copy';
                  e.dataTransfer.setData(PALETTE_MIME, item.label);
                  e.dataTransfer.setData('text/plain', item.label);
                }}
                onDragEnd={endDrag}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1.25,
                  p: 1,
                  border: 1,
                  borderColor: 'divider',
                  borderRadius: 1,
                  cursor: 'grab',
                  userSelect: 'none',
                  '&:hover, &:focus-visible': { borderColor: 'primary.main' },
                  '&:focus-visible': { outline: 'none' },
                }}
              >
                <PaletteThumbnail label={item.label} />
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 500 }}>
                    {item.label}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {item.hint}
                  </Typography>
                </Box>
              </Box>
            ))}
          </Stack>
        </Box>
      )}
      <Box
        data-testid="bi-canvas"
        onDragOver={(e) => {
          if (readOnly || !dragging) return;
          // Only empty space reaches here: blocks and sections handle their own drops.
          e.preventDefault();
          setDropAt(insertIndexAt(e.currentTarget, e.clientY, blocks.length));
        }}
        onDrop={(e) => {
          if (readOnly || !dragging) return;
          e.preventDefault();
          dropOn(insertIndexAt(e.currentTarget, e.clientY, blocks.length));
        }}
        sx={{
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
          p: 2,
          flex: 1,
          minWidth: 0,
          overflow: 'auto',
        }}
      >
        {blocks.length === 0 && (
          <Typography variant="body2" color="text.secondary">
            This page is empty.
            {!readOnly &&
              ' Drag an element from the panel, or click one to add it.'}
          </Typography>
        )}

        {blocks.map((block, index) => {
          // Data queries run behind the blocks that read them, so they are not shown.
          if (block.kind === 'sql') return null;

          const label = block.tag ?? 'Text';
          const spec = block.tag ? getComponentSpec(block.tag) : undefined;
          const isComponent = block.kind === 'component';
          const blockText = lines
            .slice(block.startLine, block.endLine)
            .join('\n');

          return (
            <React.Fragment key={`block-${index}`}>
              {lineAbove === index && dropLine}
              <Box
                data-testid="canvas-block"
                data-block-index={index}
                onDragOver={(e) => {
                  if (readOnly) return;
                  if (dragFrom === null && paletteDrag === null) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const rect = e.currentTarget.getBoundingClientRect();
                  setDropAt(
                    e.clientY < rect.top + rect.height / 2 ? index : index + 1,
                  );
                }}
                onDragLeave={(e) => {
                  if (
                    !e.currentTarget.contains(e.relatedTarget as Node | null)
                  ) {
                    setDropAt(null);
                  }
                }}
                onDrop={(e) => {
                  if (readOnly) return;
                  if (dragFrom === null && paletteDrag === null) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const rect = e.currentTarget.getBoundingClientRect();
                  dropOn(
                    e.clientY < rect.top + rect.height / 2 ? index : index + 1,
                  );
                }}
                sx={{
                  position: 'relative',
                  minWidth: 0,
                  // Reserve top space on container blocks so their hover toolbar stays reachable above child frames.
                  ...(!readOnly && block.tag && CONTAINER_TAGS.has(block.tag)
                    ? { pt: 4, px: 0.5, pb: 0.5 }
                    : {}),
                  borderRadius: 1,
                  border: 1,
                  borderColor: 'transparent',
                  opacity: dragFrom === index ? 0.5 : 1,
                  transition: 'border-color 0.15s',
                  ...(readOnly
                    ? {}
                    : {
                        // Hovering a nested element shows that element's controls only.
                        '&:hover:not(:has(.canvas-node-frame:hover)), &:focus-within':
                          { borderColor: 'divider' },
                        '&:hover:not(:has(.canvas-node-frame:hover)) .canvas-block-tools, &:focus-within .canvas-block-tools':
                          { opacity: 1 },
                      }),
                }}
              >
                {!readOnly && (
                  <Stack
                    className="canvas-block-tools"
                    direction="row"
                    alignItems="center"
                    spacing={0.25}
                    sx={{
                      position: 'absolute',
                      top: 4,
                      right: 4,
                      zIndex: 1,
                      px: 0.5,
                      py: 0.25,
                      border: 1,
                      borderColor: 'divider',
                      borderRadius: 1,
                      bgcolor: 'background.paper',
                      opacity: dragFrom === index ? 1 : 0,
                      transition: 'opacity 0.15s',
                    }}
                  >
                    <Box
                      draggable
                      role="button"
                      aria-label={`Drag ${label} to reorder`}
                      onDragStart={(e) => {
                        setDragFrom(index);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', String(index));
                      }}
                      onDragEnd={endDrag}
                      sx={{
                        cursor: 'grab',
                        display: 'flex',
                        color: 'text.secondary',
                      }}
                    >
                      <DragIndicator sx={{ fontSize: 18 }} />
                    </Box>
                    <Chip
                      size="small"
                      variant="outlined"
                      label={label}
                      sx={{ height: 20, fontSize: '0.7rem' }}
                    />
                    <Tooltip title="Move up">
                      <span>
                        <IconButton
                          size="small"
                          aria-label={`Move ${label} up`}
                          disabled={neighbourOf(index, -1) < 0}
                          onClick={() =>
                            commit(
                              moveBlock(
                                markdown,
                                index,
                                neighbourOf(index, -1),
                              ),
                            )
                          }
                        >
                          <ArrowUpward sx={{ fontSize: 16 }} />
                        </IconButton>
                      </span>
                    </Tooltip>
                    <Tooltip title="Move down">
                      <span>
                        <IconButton
                          size="small"
                          aria-label={`Move ${label} down`}
                          disabled={neighbourOf(index, 1) < 0}
                          onClick={() =>
                            commit(
                              moveBlock(markdown, index, neighbourOf(index, 1)),
                            )
                          }
                        >
                          <ArrowDownward sx={{ fontSize: 16 }} />
                        </IconButton>
                      </span>
                    </Tooltip>
                    {isComponent && spec && (
                      <Tooltip title="Edit">
                        <IconButton
                          size="small"
                          aria-label={`Edit ${label}`}
                          onClick={() => openEditor(index)}
                        >
                          <Edit sx={{ fontSize: 16 }} />
                        </IconButton>
                      </Tooltip>
                    )}
                    <Tooltip title="Delete block">
                      <IconButton
                        size="small"
                        color="error"
                        aria-label={`Delete ${label}`}
                        onClick={() => commit(removeBlock(markdown, index))}
                      >
                        <DeleteOutline sx={{ fontSize: 16 }} />
                      </IconButton>
                    </Tooltip>
                  </Stack>
                )}
                <CanvasEditContext.Provider
                  value={readOnly ? null : nestedEditFor(block)}
                >
                  <Box sx={{ minWidth: 0 }}>
                    {renderBlock(
                      sqlText ? `${sqlText}\n\n${blockText}` : blockText,
                    )}
                  </Box>
                </CanvasEditContext.Provider>
              </Box>
            </React.Fragment>
          );
        })}
        {lineAbove === -1 && dropLine}
      </Box>

      {editing && (
        <PropEditorDialog
          open
          tag={editing.tag}
          props={editing.props}
          queries={pageQueries}
          queryRows={queryRows}
          tables={schemaTables}
          onClose={cancelEdit}
          bodyText={
            editing.tag === 'Markdown'
              ? (getBlockText(markdown, editing.line) ?? '')
              : undefined
          }
          childSections={childSectionsFor(
            findComponentAt(parsed.nodes, editing.line),
          )}
          onSave={(changes, newQueries, body, nextSections) => {
            applyChanges(
              editing.line,
              editing.tag,
              changes,
              newQueries,
              body,
              nextSections,
            );
            setEditing(null);
          }}
        />
      )}
    </Box>
  );
};
