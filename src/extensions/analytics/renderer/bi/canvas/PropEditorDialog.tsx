/* eslint-disable react/jsx-props-no-spreading -- MUI Autocomplete hands render props that must be spread */
/**
 * Edit dialog for one canvas component (Plan 100). Fields come from the
 * component's spec, so every attribute the Markdown accepts can be edited here.
 *
 * Built like an IDE form, not a web page: labels above small fields, 12px text,
 * several fields per row, and a dialog that takes at most 80% of the window so a long
 * form fits without scrolling. The data source is a dropdown of the page's
 * queries and the connection's tables (the Data tab), and column fields offer
 * the columns of the chosen source.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Autocomplete,
  Box,
  Button,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  MenuItem,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { Add, DeleteOutline } from '@mui/icons-material';
import {
  canonicalPropName,
  getComponentSpec,
} from '../../../shared/analyticsBi/specs';
import type { PropSpec } from '../../../shared/analyticsBi/specs';
import type { RawProp } from '../../../shared/analyticsBi/types';
import { BUILT_IN_FORMATS } from '../../../shared/analyticsBi/format';

export type PropDraft = string | number | boolean;

/** A table from the connection's schema, as the Data tab lists it. */
export interface SchemaTableInfo {
  name: string;
  schema?: string;
  columns: { name: string; typeName?: string }[];
}

/** A SQL block on the page. */
export interface QueryInfo {
  name: string;
  sql: string;
}

/** A query the dialog asks the page to add, for a table picked as the source. */
export interface NewQuery {
  name: string;
  sql: string;
}

/** One child section (Tab or AccordionItem) managed inside the parent's edit dialog. */
export interface ChildSectionItem {
  /** 1-based line of an existing child tag, or undefined for newly added ones. */
  line?: number;
  label: string;
}

export interface ChildSectionsConfig {
  heading: string;
  itemLabel: string;
  items: ChildSectionItem[];
}

export interface PropEditorDialogProps {
  open: boolean;
  tag: string;
  props: RawProp[];
  /** The page's SQL blocks. */
  queries?: QueryInfo[];
  /** Rows of each query's last run; their keys are the available columns. */
  queryRows?: Record<string, unknown>;
  /** Tables of the connection's schema. */
  tables?: SchemaTableInfo[];
  onClose: () => void;
  /** Receives only the fields the user changed (`''` removes a prop) and any query to add. */
  onSave: (
    changes: Record<string, PropDraft>,
    newQueries: NewQuery[],
    body?: string,
    childSections?: ChildSectionItem[],
  ) => void;
  /** Text inside the element (for example a Markdown block), edited as a text area. */
  bodyText?: string;
  /** Editable child sections (e.g. Tabs → Tab items, Accordion → AccordionItem items). */
  childSections?: ChildSectionsConfig;
}

// ── Table sources ───────────────────────────────────────────────────────────

function quoteIfNeeded(name: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)
    ? name
    : `"${name.replace(/"/g, '""')}"`;
}

/** How SQL refers to the table. */
export function tableRef(table: SchemaTableInfo): string {
  const name = quoteIfNeeded(table.name);
  return table.schema ? `${quoteIfNeeded(table.schema)}.${name}` : name;
}

/** The table as the dropdown shows it: schema.name. */
export function tableLabel(table: SchemaTableInfo): string {
  return table.schema ? `${table.schema}.${table.name}` : table.name;
}

function normalizeSql(sql: string): string {
  // Collapse whitespace and case outside double-quoted identifiers only.
  return sql.trim().replace(/"(?:[^"]|"")*"|\s+|[^"\s]+/g, (tok) => {
    if (tok.startsWith('"')) return tok;
    if (/^\s+$/.test(tok)) return ' ';
    return tok.toLowerCase();
  });
}

/**
 * The query name to use for a table. Reuses a page query that already selects
 * everything from it; otherwise takes a free name (orders, orders_2, ...).
 */
export function queryForTable(
  table: SchemaTableInfo,
  existing: QueryInfo[],
): NewQuery & { exists: boolean } {
  const sql = `select * from ${tableRef(table)}`;
  const cleaned = table.name
    .replace(/[^A-Za-z0-9_]/g, '_')
    .replace(/^_+|_+$/g, '');
  const base = /^[0-9]/.test(cleaned) ? `t_${cleaned}` : cleaned || 'data';
  const names = [
    base,
    ...Array.from({ length: 998 }, (_, i) => `${base}_${i + 2}`),
  ];
  const free = names.find((n) => {
    const taken = existing.find((q) => q.name === n);
    return !taken || normalizeSql(taken.sql) === normalizeSql(sql);
  });
  const name = free ?? `${base}_x`;
  const exists = existing.some((q) => q.name === name);
  return { name, sql, exists };
}

// ── Drafts ──────────────────────────────────────────────────────────────────

/** Current attribute values as text, for the form (canonicalizing aliases). */
function draftFromProps(
  tag: string,
  props: RawProp[],
): Record<string, PropDraft> {
  return props.reduce<Record<string, PropDraft>>((out, p) => {
    const key = canonicalPropName(tag, p.name) ?? p.name;
    if (p.value.kind === 'string') return { ...out, [key]: p.value.value };
    if (p.value.kind === 'expr') return { ...out, [key]: p.value.source };
    return { ...out, [key]: true };
  }, {});
}

/** A column list in a draft: a, "a,b" or ["a","b"]. */
function parseColumns(value: PropDraft | undefined): string[] {
  if (typeof value !== 'string' || value.trim() === '') return [];
  const text = value.trim();
  if (text.startsWith('[')) {
    try {
      const list: unknown = JSON.parse(text.replace(/'/g, '"'));
      if (Array.isArray(list)) return list.map((v) => String(v));
    } catch {
      // Not a plain list: fall through to the comma form.
    }
  }
  return text
    .replace(/^\[|\]$/g, '')
    .split(',')
    .map((s) => s.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean);
}

function serializeColumns(list: string[]): string {
  if (list.length === 0) return '';
  if (list.length === 1) return list[0];
  return JSON.stringify(list);
}

// ── Form pieces ─────────────────────────────────────────────────────────────

const SECTION_ORDER = [
  'Data',
  'Titles and format',
  'Options',
  'Style and scale',
  'Other',
] as const;

/** Form section a field is shown under (only used by forms with many fields). */
function sectionFor(p: PropSpec): (typeof SECTION_ORDER)[number] {
  if (p.type === 'data' || p.type === 'column' || p.type === 'columns')
    return 'Data';
  if (p.type === 'fmt' || /title/i.test(p.name)) return 'Titles and format';
  if (p.type === 'boolean' || p.type === 'enum') return 'Options';
  if (
    p.type === 'number' ||
    p.type === 'color' ||
    p.type === 'array' ||
    p.type === 'object'
  )
    return 'Style and scale';
  return 'Other';
}

/**
 * Dialog width: never more than 80% of the window, and only as wide as the
 * content needs, so a form with two fields is not stretched across the screen.
 */
export function dialogWidthFor(
  props: PropSpec[],
  hasBody: boolean,
  span: (p: PropSpec) => number,
): string {
  if (props.length >= 8) return '80%';
  const total = props.reduce((n, p) => n + span(p), 0);
  if (hasBody) return '640px';
  if (total <= 8) return '560px';
  if (total <= 16) return '760px';
  return '80%';
}

/**
 * Keeps a typed number inside the prop's bounds (and whole when required).
 * Text that is not a plain number, such as `{expr}`, is left alone.
 */
export function clampNumber(
  text: string,
  p: Pick<PropSpec, 'min' | 'max' | 'integer'>,
): string {
  const trimmed = text.trim();
  if (trimmed === '' || Number.isNaN(Number(trimmed))) return text;
  let n = Number(trimmed);
  if (p.integer) n = Math.round(n);
  if (p.min !== undefined && n < p.min) n = p.min;
  if (p.max !== undefined && n > p.max) n = p.max;
  return String(n);
}

const NUMBER_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['yMin', 'yMax'],
  ['neutralMin', 'neutralMax'],
  ['min', 'max'],
];

function parseFiniteNumber(value: PropDraft | undefined): number | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (trimmed === '') return undefined;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : undefined;
}

export function rangeErrorFor(
  name: string,
  draft: Record<string, PropDraft | undefined>,
): string | undefined {
  const pair = NUMBER_PAIRS.find(([lo, hi]) => name === lo || name === hi);
  if (!pair) return undefined;
  const [minName, maxName] = pair;
  const minVal = parseFiniteNumber(draft[minName]);
  const maxVal = parseFiniteNumber(draft[maxName]);
  if (minVal !== undefined && maxVal !== undefined && minVal > maxVal) {
    return name === maxName ? `Must be ≥ ${minName}` : `Must be ≤ ${maxName}`;
  }
  return undefined;
}

function pairBoundsFor(
  name: string,
  draft: Record<string, PropDraft | undefined>,
): { min?: number; max?: number } {
  const pair = NUMBER_PAIRS.find(([lo, hi]) => name === lo || name === hi);
  if (!pair) return {};
  const [minName, maxName] = pair;
  return name === maxName
    ? { min: parseFiniteNumber(draft[minName]) }
    : { max: parseFiniteNumber(draft[maxName]) };
}

/** Columns each field spans in the 12-column grid. */
function spanFor(p: PropSpec): number {
  switch (p.type) {
    case 'boolean':
    case 'number':
    case 'enum':
      return 2;
    case 'fmt':
    case 'color':
    case 'column':
    case 'columns':
      return 3;
    case 'data':
      return 6;
    case 'array':
    case 'object':
      return 6;
    default:
      return 4;
  }
}

const CONTROL_SX = {
  '& .MuiInputBase-root': {
    fontSize: 12,
    minHeight: 28,
    // The app theme fixes input roots at 48px; this form is compact.
    height: 'auto',
    borderRadius: 0.5,
    py: 0,
  },
  '& .MuiInputBase-input': { py: '4px', px: '8px', height: '20px' },
  '& .MuiOutlinedInput-notchedOutline': { borderColor: 'divider' },
  '& .MuiInputBase-root.MuiAutocomplete-inputRoot': {
    py: 0,
    pl: 0,
    pr: '28px',
  },
  '& .MuiAutocomplete-input': { p: '4px 8px !important', height: '20px' },
  '& .MuiInputBase-root.MuiAutocomplete-inputRoot.MuiInputBase-adornedEnd': {
    pr: '28px',
  },
  '& .MuiSelect-select': { py: '4px !important', minHeight: '20px !important' },
};

const MENU_ITEM_SX = { fontSize: 12, minHeight: 26, py: 0.25 };

const BUTTON_SX = {
  textTransform: 'none',
  fontSize: 12,
  height: 26,
  minWidth: 64,
  borderRadius: 0.5,
  boxShadow: 'none',
} as const;

interface FieldProps {
  label: string;
  hint?: string;
  required?: boolean;
  span: number;
  children: React.ReactNode;
}

const Field: React.FC<FieldProps> = ({
  label,
  hint,
  required,
  span,
  children,
}) => (
  <Box sx={{ gridColumn: `span ${span}`, minWidth: 0 }}>
    <Tooltip title={hint ?? ''} placement="top-start" enterDelay={500}>
      <Typography
        component="label"
        sx={{
          display: 'block',
          fontSize: 11,
          lineHeight: '14px',
          fontWeight: 500,
          color: 'text.secondary',
          mb: 0.25,
          width: 'fit-content',
        }}
      >
        {label}
        {required ? ' *' : ''}
      </Typography>
    </Tooltip>
    {children}
  </Box>
);

type DataOption =
  | { kind: 'query'; label: string; detail: string }
  | { kind: 'table'; label: string; detail: string; table: SchemaTableInfo };

export const PropEditorDialog: React.FC<PropEditorDialogProps> = ({
  open,
  tag,
  props,
  queries = [],
  queryRows,
  tables = [],
  bodyText,
  childSections,
  onClose,
  onSave,
}) => {
  const spec = getComponentSpec(tag);
  const initial = useMemo(() => draftFromProps(tag, props), [tag, props]);
  const [draft, setDraft] =
    useState<Record<string, PropDraft | undefined>>(initial);
  // Tables picked as a source in this session, by the query name they will get.
  const [picked, setPicked] = useState<
    Record<string, { table: SchemaTableInfo; query: NewQuery; exists: boolean }>
  >({});

  const [body, setBody] = useState(bodyText ?? '');
  const [sections, setSections] = useState<ChildSectionItem[]>(
    () => childSections?.items ?? [],
  );
  const lastNumberKeyRef = useRef<Record<string, string>>({});

  useEffect(() => {
    if (open) {
      setBody(bodyText ?? '');
      setDraft(initial);
      setPicked({});
      setSections(childSections?.items ?? []);
    }
  }, [open, initial, bodyText, childSections]);

  const dataOptions = useMemo<DataOption[]>(
    () => [
      ...queries.map<DataOption>((q) => ({
        kind: 'query',
        label: q.name,
        detail: 'query',
      })),
      ...tables.map<DataOption>((t) => ({
        kind: 'table',
        label: tableLabel(t),
        detail: `${t.columns.length} columns`,
        table: t,
      })),
    ],
    [queries, tables],
  );

  if (!spec) return null;

  const setField = (name: string, value: PropDraft | undefined) =>
    setDraft((d) => ({ ...d, [name]: value }));

  const dataProp = spec.props.find((p) => p.type === 'data');
  const dataValue = dataProp ? draft[dataProp.name] : undefined;

  /** Columns of the chosen source, for the column fields. */
  const columnNames = (): { name: string; type?: string }[] => {
    const key = typeof dataValue === 'string' ? dataValue.trim() : '';
    if (!key) return [];
    const fromTable = picked[key]?.table;
    if (fromTable) {
      return fromTable.columns.map((c) => ({ name: c.name, type: c.typeName }));
    }
    const rows = queryRows?.[key];
    if (Array.isArray(rows) && rows.length > 0) {
      const first = rows[0];
      if (first && typeof first === 'object') {
        return Object.keys(first as Record<string, unknown>).map((name) => ({
          name,
        }));
      }
    }
    // A query that has not run: read the columns from the table it selects from.
    const sql = queries.find((q) => q.name === key)?.sql ?? '';
    const from = /\bfrom\s+("?[\w.]+"?)/i.exec(sql)?.[1]?.replace(/"/g, '');
    const table = from
      ? tables.find((t) => tableLabel(t) === from || t.name === from)
      : undefined;
    return (table?.columns ?? []).map((c) => ({
      name: c.name,
      type: c.typeName,
    }));
  };

  const chooseSource = (propName: string, option: DataOption | string) => {
    if (typeof option === 'string') {
      setField(propName, option);
      return;
    }
    if (option.kind === 'query') {
      setField(propName, option.label);
      return;
    }
    const query = queryForTable(option.table, queries);
    setPicked((p) => ({
      ...p,
      [query.name]: { table: option.table, query, exists: query.exists },
    }));
    setField(propName, query.name);
  };

  const numberOrDraft = (
    p: PropSpec,
    value: PropDraft | undefined,
  ): PropDraft => {
    if (value === undefined) return '';
    return p.type === 'number' && typeof value === 'string'
      ? clampNumber(value, p)
      : value;
  };

  const hasValidationError = spec.props.some(
    (p) => p.type === 'number' && Boolean(rangeErrorFor(p.name, draft)),
  );

  const save = () => {
    if (hasValidationError) return;
    const changes = spec.props
      .filter((p) => initial[p.name] !== draft[p.name])
      .reduce<Record<string, PropDraft>>(
        (acc, p) => ({
          ...acc,
          [p.name]: numberOrDraft(p, draft[p.name]),
        }),
        {},
      );
    const used =
      typeof dataValue === 'string' ? picked[dataValue.trim()] : undefined;
    const sectionsChanged =
      childSections !== undefined &&
      (sections.length !== childSections.items.length ||
        sections.some(
          (item, i) =>
            item.line !== childSections.items[i]?.line ||
            item.label !== childSections.items[i]?.label,
        ));
    const queriesToAdd =
      used && !used.exists
        ? [{ name: used.query.name, sql: used.query.sql }]
        : [];
    const nextBody =
      bodyText !== undefined && body !== bodyText ? body : undefined;
    if (sectionsChanged) {
      onSave(changes, queriesToAdd, nextBody, sections);
    } else {
      onSave(changes, queriesToAdd, nextBody);
    }
  };

  const renderField = (p: PropSpec) => {
    const value = draft[p.name];
    const text = value === undefined ? '' : String(value);
    const span = spanFor(p);

    if (p.type === 'boolean') {
      return (
        <Field key={p.name} label="" span={span}>
          <Tooltip title={p.description ?? ''} placement="top-start">
            <FormControlLabel
              sx={{
                m: 0,
                mt: '14px',
                '& .MuiFormControlLabel-label': { fontSize: 12 },
              }}
              control={
                <Checkbox
                  size="small"
                  sx={{ p: '3px', mr: 0.5 }}
                  checked={
                    value === undefined
                      ? p.default === 'true'
                      : value === true || value === 'true'
                  }
                  onChange={(e) =>
                    // Matching the default leaves the attribute out of the page.
                    setField(
                      p.name,
                      e.target.checked === (p.default === 'true')
                        ? undefined
                        : e.target.checked,
                    )
                  }
                />
              }
              label={p.name}
            />
          </Tooltip>
        </Field>
      );
    }

    if (p.type === 'enum' && p.values) {
      return (
        <Field
          key={p.name}
          label={p.name}
          hint={p.description}
          required={p.required}
          span={span}
        >
          <TextField
            select
            hiddenLabel
            size="small"
            fullWidth
            sx={CONTROL_SX}
            value={typeof value === 'string' ? value : ''}
            onChange={(e) => setField(p.name, e.target.value)}
            SelectProps={{ MenuProps: { MenuListProps: { dense: true } } }}
          >
            <MenuItem value="" sx={MENU_ITEM_SX}>
              <em>Default</em>
            </MenuItem>
            {p.values.map((v) => (
              <MenuItem key={v} value={v} sx={MENU_ITEM_SX}>
                {v}
              </MenuItem>
            ))}
          </TextField>
        </Field>
      );
    }

    if (p.type === 'data') {
      return (
        <Field
          key={p.name}
          label={p.name}
          hint={p.description}
          required={p.required}
          span={span}
        >
          <Autocomplete<DataOption, false, false, true>
            freeSolo
            size="small"
            options={dataOptions}
            groupBy={(o) => (o.kind === 'query' ? 'Page queries' : 'Tables')}
            // Opening with a value already chosen lists everything, not just that value.
            filterOptions={(options, state) => {
              const typed = state.inputValue.trim().toLowerCase();
              if (
                !typed ||
                options.some((o) => o.label.toLowerCase() === typed)
              )
                return options;
              return options.filter((o) =>
                o.label.toLowerCase().includes(typed),
              );
            }}
            getOptionLabel={(o) => (typeof o === 'string' ? o : o.label)}
            inputValue={text}
            onInputChange={(_e, v, reason) => {
              if (reason === 'input' || reason === 'clear') setField(p.name, v);
            }}
            onChange={(_e, v) => {
              if (v) chooseSource(p.name, v);
            }}
            ListboxProps={{ style: { maxHeight: 260 } }}
            renderOption={(optionProps, o) => (
              <li
                {...optionProps}
                key={`${o.kind}-${o.label}`}
                style={{ fontSize: 12, padding: '2px 8px' }}
              >
                <span style={{ flex: 1 }}>{o.label}</span>
                <span style={{ opacity: 0.55, fontSize: 11 }}>{o.detail}</span>
              </li>
            )}
            renderInput={(params) => (
              <TextField
                {...params}
                hiddenLabel
                placeholder="Choose a query or table"
                sx={CONTROL_SX}
              />
            )}
          />
        </Field>
      );
    }

    if (p.type === 'fmt') {
      return (
        <Field
          key={p.name}
          label={p.name}
          hint={p.description}
          required={p.required}
          span={span}
        >
          <Autocomplete<string, false, false, true>
            freeSolo
            size="small"
            options={[...BUILT_IN_FORMATS]}
            filterOptions={(options, state) => {
              const typed = state.inputValue.trim().toLowerCase();
              if (!typed || options.some((o) => o.toLowerCase() === typed))
                return options;
              return options.filter((o) => o.toLowerCase().includes(typed));
            }}
            inputValue={text}
            onInputChange={(_e, v, reason) => {
              if (reason === 'input' || reason === 'clear') setField(p.name, v);
            }}
            onChange={(_e, v) => {
              if (typeof v === 'string') setField(p.name, v);
            }}
            ListboxProps={{ style: { maxHeight: 260 } }}
            renderOption={(optionProps, o) => (
              <li
                {...optionProps}
                key={o}
                style={{ fontSize: 12, padding: '2px 8px' }}
              >
                {o}
              </li>
            )}
            renderInput={(params) => (
              <TextField
                {...params}
                hiddenLabel
                placeholder="Default"
                sx={CONTROL_SX}
              />
            )}
          />
        </Field>
      );
    }

    if (p.type === 'color') {
      const hex = /^#[0-9a-fA-F]{6}$/.test(text) ? text : '#236aa4';
      return (
        <Field
          key={p.name}
          label={p.name}
          hint={p.description}
          required={p.required}
          span={span}
        >
          <TextField
            hiddenLabel
            size="small"
            fullWidth
            placeholder="#236aa4"
            sx={CONTROL_SX}
            value={text}
            onChange={(e) => setField(p.name, e.target.value)}
            InputProps={{
              endAdornment: (
                <input
                  type="color"
                  aria-label={`${p.name} picker`}
                  value={hex}
                  onChange={(e) => setField(p.name, e.target.value)}
                  style={{
                    width: 20,
                    height: 20,
                    padding: 0,
                    border: 0,
                    background: 'none',
                    cursor: 'pointer',
                  }}
                />
              ),
            }}
          />
        </Field>
      );
    }

    if (p.type === 'column' || p.type === 'columns') {
      const available = columnNames();
      const names = available.map((c) => c.name);
      const typeOf = (n: string) => available.find((c) => c.name === n)?.type;
      const placeholder =
        names.length > 0 ? 'Choose a column' : 'Type a column name';
      const renderOption = (
        optionProps: React.HTMLAttributes<HTMLLIElement>,
        o: string,
      ) => (
        <li
          {...optionProps}
          key={o}
          style={{ fontSize: 12, padding: '2px 8px' }}
        >
          <span style={{ flex: 1 }}>{o}</span>
          <span style={{ opacity: 0.55, fontSize: 11 }}>{typeOf(o)}</span>
        </li>
      );
      if (p.type === 'columns') {
        return (
          <Field
            key={p.name}
            label={p.name}
            hint={p.description}
            required={p.required}
            span={span}
          >
            <Autocomplete<string, true, false, true>
              multiple
              freeSolo
              size="small"
              options={names}
              filterSelectedOptions
              value={parseColumns(value)}
              onChange={(_e, v) => setField(p.name, serializeColumns(v))}
              ListboxProps={{ style: { maxHeight: 260 } }}
              renderOption={renderOption}
              renderTags={(tags, getTagProps) =>
                tags.map((t, index) => (
                  <Chip
                    {...getTagProps({ index })}
                    key={t}
                    size="small"
                    label={t}
                    sx={{ height: 18, fontSize: 11, borderRadius: 0.5 }}
                  />
                ))
              }
              renderInput={(params) => (
                <TextField
                  {...params}
                  hiddenLabel
                  placeholder={placeholder}
                  sx={CONTROL_SX}
                />
              )}
            />
          </Field>
        );
      }
      return (
        <Field
          key={p.name}
          label={p.name}
          hint={p.description}
          required={p.required}
          span={span}
        >
          <Autocomplete<string, false, false, true>
            freeSolo
            size="small"
            options={names}
            filterOptions={(options, state) => {
              const typed = state.inputValue.trim().toLowerCase();
              if (!typed || options.some((o) => o.toLowerCase() === typed))
                return options;
              return options.filter((o) => o.toLowerCase().includes(typed));
            }}
            inputValue={text}
            onInputChange={(_e, v, reason) => {
              if (reason === 'input' || reason === 'clear') setField(p.name, v);
            }}
            onChange={(_e, v) => {
              if (typeof v === 'string') setField(p.name, v);
            }}
            ListboxProps={{ style: { maxHeight: 260 } }}
            renderOption={renderOption}
            renderInput={(params) => (
              <TextField
                {...params}
                hiddenLabel
                placeholder={placeholder}
                sx={CONTROL_SX}
              />
            )}
          />
        </Field>
      );
    }

    const isNumber = p.type === 'number';
    const pairBounds = isNumber ? pairBoundsFor(p.name, draft) : {};
    const effectiveMin = p.min ?? pairBounds.min;
    const effectiveMax = p.max ?? pairBounds.max;
    const errorText = isNumber ? rangeErrorFor(p.name, draft) : undefined;

    return (
      <Field
        key={p.name}
        label={p.name}
        hint={p.description}
        required={p.required}
        span={span}
      >
        <TextField
          hiddenLabel
          size="small"
          fullWidth
          type={isNumber ? 'number' : 'text'}
          error={Boolean(errorText)}
          helperText={errorText}
          FormHelperTextProps={{ sx: { fontSize: 11, mx: 0, mt: 0.25 } }}
          inputProps={
            isNumber
              ? {
                  min: effectiveMin,
                  max: effectiveMax,
                  step: p.integer ? 1 : 'any',
                }
              : undefined
          }
          sx={CONTROL_SX}
          value={text}
          onKeyDown={(e) => {
            if (!isNumber) return;
            const prevKey = lastNumberKeyRef.current[p.name];
            lastNumberKeyRef.current[p.name] = e.key;
            if (p.min !== undefined && p.min >= 0 && e.key === '-') {
              const target = e.target as HTMLInputElement;
              const pos = target.selectionStart;
              const charBefore =
                pos !== null && pos > 0 ? target.value[pos - 1] : undefined;
              const afterExponent =
                charBefore === 'e' ||
                charBefore === 'E' ||
                prevKey === 'e' ||
                prevKey === 'E';
              if (!afterExponent) {
                e.preventDefault();
              }
            }
          }}
          onBlur={() => {
            if (isNumber) {
              setField(p.name, clampNumber(text, p));
            }
          }}
          // Starter text such as "New section" is replaced when typing.
          onFocus={(e) => e.target.select()}
          onChange={(e) => setField(p.name, e.target.value)}
        />
      </Field>
    );
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth={false}
      PaperProps={{
        sx: {
          width: dialogWidthFor(
            spec?.props ?? [],
            bodyText !== undefined,
            spanFor,
          ),
          maxWidth: '80%',
          maxHeight: '85vh',
          borderRadius: 1,
        },
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            save();
          }
        },
      }}
    >
      <DialogTitle
        sx={{
          display: 'flex',
          alignItems: 'baseline',
          gap: 1,
          px: 1.5,
          py: 0.75,
          fontSize: 13,
          fontWeight: 600,
          borderBottom: 1,
          borderColor: 'divider',
        }}
      >
        Edit {spec.name}
        <Typography
          component="span"
          noWrap
          sx={{ fontSize: 11, fontWeight: 400, color: 'text.secondary' }}
        >
          {spec.description}
        </Typography>
      </DialogTitle>
      <DialogContent sx={{ px: 1.5, py: 1.25 }}>
        {bodyText !== undefined && (
          <Field label="text (Markdown)" span={12}>
            <TextField
              autoFocus
              multiline
              minRows={6}
              maxRows={16}
              fullWidth
              size="small"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              sx={{
                ...CONTROL_SX,
                '& .MuiInputBase-root': {
                  ...CONTROL_SX['& .MuiInputBase-root'],
                  fontFamily: 'Menlo, Consolas, monospace',
                  alignItems: 'flex-start',
                },
              }}
            />
          </Field>
        )}
        {spec.props.length === 0 && bodyText === undefined && (
          <Typography variant="body2" color="text.secondary" sx={{ pt: 1 }}>
            This block has no settings.
          </Typography>
        )}
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: 'repeat(12, minmax(0, 1fr))',
            columnGap: 1.5,
            rowGap: 1,
            gridAutoFlow: 'row dense',
            pt: 1,
          }}
        >
          {spec.props.length >= 8
            ? SECTION_ORDER.map((section) => {
                const fields = spec.props.filter(
                  (p) => sectionFor(p) === section,
                );
                if (fields.length === 0) return null;
                return (
                  <Box
                    key={section}
                    sx={{
                      gridColumn: '1 / -1',
                      display: 'grid',
                      gridTemplateColumns: 'repeat(12, minmax(0, 1fr))',
                      columnGap: 1.5,
                      rowGap: 1,
                      gridAutoFlow: 'row dense',
                    }}
                  >
                    <Typography
                      sx={{
                        gridColumn: '1 / -1',
                        fontSize: 10,
                        fontWeight: 600,
                        letterSpacing: 0.6,
                        textTransform: 'uppercase',
                        color: 'text.secondary',
                        borderBottom: 1,
                        borderColor: 'divider',
                        pb: 0.25,
                        mt: 0.5,
                      }}
                    >
                      {section}
                    </Typography>
                    {fields.map(renderField)}
                  </Box>
                );
              })
            : spec.props.map(renderField)}
        </Box>
        {childSections && (
          <Box sx={{ mt: 1.5 }}>
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderBottom: 1,
                borderColor: 'divider',
                pb: 0.5,
                mb: 1,
              }}
            >
              <Typography
                sx={{
                  fontSize: 10,
                  fontWeight: 600,
                  letterSpacing: 0.6,
                  textTransform: 'uppercase',
                  color: 'text.secondary',
                }}
              >
                {childSections.heading}
              </Typography>
              <Button
                size="small"
                variant="outlined"
                startIcon={<Add sx={{ fontSize: 14 }} />}
                sx={{ ...BUTTON_SX, height: 22, fontSize: 11, px: 1 }}
                onClick={() =>
                  setSections((prev) => [
                    ...prev,
                    {
                      label: `${childSections.itemLabel} ${prev.length + 1}`,
                    },
                  ])
                }
              >
                Add {childSections.itemLabel.toLowerCase()}
              </Button>
            </Box>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
              {sections.map((item, idx) => (
                <Box
                  // eslint-disable-next-line react/no-array-index-key
                  key={item.line ?? `new-${idx}`}
                  sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}
                >
                  <TextField
                    hiddenLabel
                    size="small"
                    fullWidth
                    placeholder={`${childSections.itemLabel} ${idx + 1}`}
                    inputProps={{
                      'aria-label': `${childSections.itemLabel} ${idx + 1} label`,
                    }}
                    sx={CONTROL_SX}
                    value={item.label}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSections((prev) =>
                        prev.map((s, i) =>
                          i === idx ? { ...s, label: val } : s,
                        ),
                      );
                    }}
                  />
                  <Tooltip
                    title={`Remove ${childSections.itemLabel.toLowerCase()}`}
                  >
                    <span>
                      <IconButton
                        size="small"
                        color="error"
                        aria-label={`Remove ${childSections.itemLabel} ${idx + 1}`}
                        disabled={sections.length <= 1}
                        onClick={() =>
                          setSections((prev) =>
                            prev.filter((_, i) => i !== idx),
                          )
                        }
                        sx={{ p: 0.5 }}
                      >
                        <DeleteOutline sx={{ fontSize: 16 }} />
                      </IconButton>
                    </span>
                  </Tooltip>
                </Box>
              ))}
            </Box>
          </Box>
        )}
      </DialogContent>
      <DialogActions
        sx={{
          px: 1.5,
          py: 0.75,
          borderTop: 1,
          borderColor: 'divider',
          gap: 0.5,
        }}
      >
        <Typography sx={{ flex: 1, fontSize: 11, color: 'text.secondary' }}>
          Ctrl+Enter to save
        </Typography>
        <Button
          size="small"
          variant="outlined"
          sx={BUTTON_SX}
          onClick={onClose}
        >
          Cancel
        </Button>
        <Button
          size="small"
          variant="contained"
          sx={BUTTON_SX}
          disabled={hasValidationError}
          onClick={save}
        >
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
};
