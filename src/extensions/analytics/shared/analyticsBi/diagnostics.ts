/* eslint-disable no-continue -- the SQL scanner reads most clearly with early continues */
/**
 * Editor diagnostics for an Analytics page (Plan 101a, issue #708 item 4).
 *
 * Pure checks that run as the user types, against the page's own Markdown and
 * the connection's schema. Each problem has a range in the Markdown (1-based
 * lines and columns, end column exclusive, as Monaco markers use), so the
 * editor can underline it and the Problems panel can jump to it.
 *
 * Not a per-dialect SQL parser: SQL is checked for problems that hold on every
 * database (unclosed quotes, unbalanced parentheses, `;`, unknown blocks and
 * tables). Syntax the database rejects shows when the block runs.
 */
import { collectSqlNodes, parsePage } from './parser';
import { buildPageGraph } from './graph';
import {
  allComponentNames,
  canonicalComponentName,
  canonicalPropName,
  getComponentSpec,
} from './specs';
import { componentPropIssues } from './validate';
import { parseExpression } from './expressions/parser';
import type { ComponentNode, PageNode, SqlNode } from './types';

export type DiagnosticSeverity = 'error' | 'warning';

export interface PageDiagnostic {
  severity: DiagnosticSeverity;
  /** What kind of problem, for tests and filtering. */
  code: string;
  message: string;
  line: number;
  column: number;
  endLine: number;
  /** Exclusive. */
  endColumn: number;
}

export interface SchemaTableRef {
  name: string;
  schema?: string | null;
}

export interface DiagnoseOptions {
  /**
   * Tables of the connection. Leave out (or pass null) while the schema is
   * loading or unknown: tables are then not checked.
   */
  tables?: SchemaTableRef[] | null;
  /** Errors the database returned for blocks that ran, by block name. */
  queryErrors?: Record<string, string | null | undefined>;
}

// ─── Small helpers ───────────────────────────────────────────────────────────

/** Edit distance, for "Did you mean". */
function distance(a: string, b: string): number {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  const row = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i += 1) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= y.length; j += 1) {
      const temp = row[j];
      row[j] = Math.min(
        row[j] + 1,
        row[j - 1] + 1,
        prev + (x[i - 1] === y[j - 1] ? 0 : 1),
      );
      prev = temp;
    }
  }
  return row[y.length];
}

/** The closest candidate, if it is close enough to be a typo. */
export function closestMatch(
  word: string,
  candidates: Iterable<string>,
): string | undefined {
  let best: string | undefined;
  let bestScore = Infinity;
  const limit = Math.max(2, Math.floor(word.length / 3));
  Array.from(candidates).forEach((candidate) => {
    const score = distance(word, candidate);
    if (score < bestScore && score <= limit) {
      best = candidate;
      bestScore = score;
    }
  });
  return best;
}

const didYouMean = (
  suggestion: string | undefined,
  wrap = (s: string) => `"${s}"`,
) => (suggestion ? ` Did you mean ${wrap(suggestion)}?` : '');

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const IDENT_RE = /^[A-Za-z_]\w*$/;

class LineIndex {
  readonly lines: string[];

  constructor(markdown: string) {
    this.lines = markdown.split('\n');
  }

  text(line: number): string {
    return this.lines[line - 1] ?? '';
  }

  /** The whole line, without leading spaces. */
  lineRange(line: number) {
    const text = this.text(line);
    const start = text.length - text.trimStart().length;
    return {
      line,
      column: start + 1,
      endLine: line,
      endColumn: Math.max(start + 2, text.length + 1),
    };
  }

  /**
   * The first match of `pattern` on `line` or the next `span` lines (an
   * attribute can sit on a later line of a tag). `group` picks the part to
   * underline. Falls back to the whole line.
   */
  find(line: number, pattern: RegExp, group = 0, span = 0) {
    for (let l = line; l <= Math.min(line + span, this.lines.length); l += 1) {
      const re = new RegExp(pattern.source, pattern.flags.replace('g', ''));
      const m = re.exec(this.text(l));
      if (m) {
        const part = m[group] ?? m[0];
        const offset = m.index + m[0].indexOf(part);
        return {
          line: l,
          column: offset + 1,
          endLine: l,
          endColumn: offset + 1 + Math.max(1, part.length),
        };
      }
    }
    return this.lineRange(line);
  }
}

// ─── Components ──────────────────────────────────────────────────────────────

/**
 * Every component with the component it sits in (inline ones too), and the
 * names the `{#each … as name}` blocks around it define.
 */
function walkComponents(
  nodes: PageNode[],
  parent: ComponentNode | null,
  visit: (
    node: ComponentNode,
    parent: ComponentNode | null,
    scope: ReadonlySet<string>,
  ) => void,
  scope: ReadonlySet<string> = new Set(),
): void {
  nodes.forEach((node) => {
    if (node.type === 'component') {
      visit(node, parent, scope);
      walkComponents(node.children, node, visit, scope);
    } else if (node.type === 'each') {
      const inner = new Set(scope);
      inner.add(node.item);
      if (node.index) inner.add(node.index);
      walkComponents(node.children, parent, visit, inner);
    } else if (node.type === 'if') {
      node.branches.forEach((b) =>
        walkComponents(b.children, parent, visit, scope),
      );
    } else if (node.type === 'markdown') {
      node.slots.forEach((slot) => {
        if (slot.kind === 'component') {
          visit(slot.node, parent, scope);
          walkComponents(slot.node.children, slot.node, visit, scope);
        }
      });
    }
  });
}

/** How far after its first line a tag's attributes are looked for. */
const TAG_SPAN = 30;

function checkComponents(
  nodes: PageNode[],
  queryNames: Set<string>,
  index: LineIndex,
  out: PageDiagnostic[],
): void {
  const componentNames = allComponentNames(true);
  walkComponents(nodes, null, (node, parent, scope) => {
    const tagRange = index.find(
      node.line,
      new RegExp(`<(${escapeRe(node.tag)})\\b`),
      1,
    );
    const spec = getComponentSpec(node.tag);
    if (!spec) {
      out.push({
        severity: 'error',
        code: 'unknown-component',
        message: `Unknown component <${node.tag}>.${didYouMean(
          closestMatch(node.tag, componentNames),
          (s) => `<${s}>`,
        )}`,
        ...tagRange,
      });
      return;
    }

    const propRange = (name: string) =>
      index.find(
        node.line,
        new RegExp(`(?:^|[\\s<])(${escapeRe(name)})(?=\\s*=|[\\s/>]|$)`),
        1,
        node.selfClosing ? TAG_SPAN : 3,
      );

    // Unknown and retired attributes
    const propNames = spec.props.flatMap((p) => [p.name, ...(p.aliases ?? [])]);
    componentPropIssues(node).forEach((issue) => {
      out.push({
        severity: 'warning',
        code: issue.retired ? 'retired-prop' : 'unknown-prop',
        message: issue.retired
          ? issue.message
          : `${issue.message}.${didYouMean(closestMatch(issue.prop, propNames))}`,
        ...propRange(issue.prop),
      });
    });

    // Required attributes
    const present = new Set(
      node.props.map((p) => canonicalPropName(node.tag, p.name) ?? p.name),
    );
    spec.props
      .filter((p) => p.required && !present.has(p.name))
      .forEach((p) => {
        out.push({
          severity: 'error',
          code: 'missing-prop',
          message:
            p.type === 'data'
              ? `<${spec.name}> needs data={...}: the name of a SQL block on the page`
              : `<${spec.name}> needs ${p.name}="..."`,
          ...tagRange,
        });
      });

    // Values
    node.props.forEach((prop) => {
      const canonical = canonicalPropName(node.tag, prop.name);
      const propSpec = canonical
        ? spec.props.find((p) => p.name === canonical)
        : undefined;
      if (!propSpec) return;

      if (prop.value.kind === 'expr') {
        try {
          parseExpression(prop.value.source);
        } catch (error) {
          out.push({
            severity: 'error',
            code: 'bad-expression',
            message: `${prop.name}={${prop.value.source}}: ${(error as Error).message}`,
            ...propRange(prop.name),
          });
          return;
        }
      }

      if (propSpec.type === 'data' && prop.value.kind !== 'flag') {
        const source =
          prop.value.kind === 'expr'
            ? prop.value.source.trim()
            : prop.value.value;
        // A SQL block, or a name an enclosing {#each} defines (expressions only).
        if (
          IDENT_RE.test(source) &&
          !queryNames.has(source) &&
          !(prop.value.kind === 'expr' && scope.has(source))
        ) {
          out.push({
            severity: 'error',
            code: 'missing-query',
            message: `<${spec.name}> uses data={${source}}, but there is no SQL block named "${source}".${didYouMean(
              closestMatch(source, queryNames),
            )}`,
            ...index.find(
              node.line,
              new RegExp(
                `${escapeRe(prop.name)}\\s*=\\s*[{"']?\\s*(${escapeRe(source)})`,
              ),
              1,
              node.selfClosing ? TAG_SPAN : 3,
            ),
          });
        }
        return;
      }

      if (prop.value.kind !== 'string') return;
      const { value } = prop.value;
      if (propSpec.type === 'enum' && propSpec.values?.length) {
        const ok = propSpec.values.some(
          (v) => v.toLowerCase() === value.toLowerCase(),
        );
        if (!ok) {
          out.push({
            severity: 'error',
            code: 'bad-value',
            message: `"${value}" is not a valid ${prop.name} for <${spec.name}>. Use one of: ${propSpec.values.join(', ')}`,
            ...propRange(prop.name),
          });
        }
      } else if (
        propSpec.type === 'number' &&
        value.trim() !== '' &&
        !Number.isFinite(Number(value))
      ) {
        out.push({
          severity: 'error',
          code: 'bad-value',
          message: `${prop.name} on <${spec.name}> must be a number, not "${value}"`,
          ...propRange(prop.name),
        });
      } else if (
        propSpec.type === 'boolean' &&
        !['true', 'false', ''].includes(value.trim().toLowerCase())
      ) {
        out.push({
          severity: 'warning',
          code: 'bad-value',
          message: `${prop.name} on <${spec.name}> is true or false, not "${value}"`,
          ...propRange(prop.name),
        });
      }
    });

    // Placement
    if (spec.parent?.length) {
      const parentName = parent
        ? canonicalComponentName(parent.tag)
        : undefined;
      if (!parentName || !spec.parent.includes(parentName)) {
        out.push({
          severity: 'error',
          code: 'wrong-parent',
          message: `<${spec.name}> must be inside ${spec.parent
            .map((p) => `<${p}>`)
            .join(' or ')}`,
          ...tagRange,
        });
      }
    }
  });
}

// ─── SQL ─────────────────────────────────────────────────────────────────────

interface SqlScan {
  /** The SQL with strings blanked to \0 and comments to spaces. */
  masked: string;
  /**
   * The SQL with comments, strings and quoted identifiers blanked: where
   * `{{name}}` references count, as for the runtime.
   */
  executable: string;
  semicolons: number[];
  unclosed?: { at: number; what: string };
  unbalanced: Array<{ at: number; message: string }>;
}

const OPENERS: Record<string, { close: string; what: string }> = {
  "'": { close: "'", what: 'string' },
  '"': { close: '"', what: 'quoted identifier' },
  '`': { close: '`', what: 'quoted identifier' },
};

function scanSql(sql: string): SqlScan {
  const chars = sql.split('');
  const code = sql.split('');
  const semicolons: number[] = [];
  const parens: number[] = [];
  const unbalanced: SqlScan['unbalanced'] = [];
  let unclosed: SqlScan['unclosed'];
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    const next = sql[i + 1];
    if (c === '-' && next === '-') {
      while (i < sql.length && sql[i] !== '\n') {
        chars[i] = ' ';
        code[i] = ' ';
        i += 1;
      }
      continue;
    }
    if (c === '/' && next === '*') {
      const start = i;
      const end = sql.indexOf('*/', i + 2);
      const stop = end === -1 ? sql.length : end + 2;
      for (let k = i; k < stop; k += 1) {
        if (sql[k] !== '\n') {
          chars[k] = ' ';
          code[k] = ' ';
        }
      }
      if (end === -1) unclosed = unclosed ?? { at: start, what: 'comment' };
      i = stop;
      continue;
    }
    // `${inputs.x.value}`: an input, not SQL.
    if (c === '$' && next === '{') {
      const end = sql.indexOf('}', i);
      i = end === -1 ? sql.length : end + 1;
      continue;
    }
    const opener = OPENERS[c];
    if (opener) {
      const start = i;
      i += 1;
      let closed = false;
      while (i < sql.length) {
        if (sql[i] === '\\' && c === "'") {
          i += 2;
          continue;
        }
        if (sql[i] === opener.close) {
          if (sql[i + 1] === opener.close) {
            i += 2;
            continue;
          }
          closed = true;
          break;
        }
        i += 1;
      }
      const stop = closed ? i + 1 : sql.length;
      for (let k = start; k < stop; k += 1) {
        if (sql[k] !== '\n') {
          chars[k] = c === "'" ? '\0' : chars[k];
          code[k] = ' ';
        }
      }
      if (!closed) unclosed = unclosed ?? { at: start, what: opener.what };
      i = stop;
      continue;
    }
    if (c === '(') parens.push(i);
    else if (c === ')') {
      if (parens.length) parens.pop();
      else unbalanced.push({ at: i, message: 'This ) has no matching (' });
    } else if (c === ';') semicolons.push(i);
    i += 1;
  }
  parens.forEach((at) =>
    unbalanced.push({ at, message: 'This ( is never closed' }),
  );
  return {
    masked: chars.join(''),
    executable: code.join(''),
    semicolons,
    unclosed,
    unbalanced,
  };
}

const SYSTEM_SCHEMAS = new Set([
  'information_schema',
  'pg_catalog',
  'sys',
  'system',
  'mysql',
  'performance_schema',
]);
const PSEUDO_TABLES = new Set(['dual']);

/** Words that end a FROM list, so they are never read as an alias. */
const CLAUSE_WORDS = new Set([
  'where',
  'join',
  'inner',
  'left',
  'right',
  'full',
  'cross',
  'natural',
  'outer',
  'on',
  'using',
  'group',
  'order',
  'having',
  'limit',
  'offset',
  'union',
  'intersect',
  'except',
  'window',
  'qualify',
  'fetch',
  'for',
  'lateral',
  'pivot',
  'unpivot',
  'tablesample',
]);

interface TableRef {
  at: number;
  length: number;
  parts: string[];
}

const SEGMENT = String.raw`(?:"(?:[^"]|"")+"|\x60[^\x60]+\x60|\[[^\]]+\]|[A-Za-z_][\w$]*)`;

/** Table names after FROM and JOIN, outside function calls and strings. */
function tableRefs(masked: string): { refs: TableRef[]; ctes: Set<string> } {
  const ctes = new Set<string>();
  const cteRe = new RegExp(
    String.raw`(?:\bwith\b(?:\s+recursive\b)?|,)\s*(${SEGMENT})\s*(?:\([^()]*\)\s*)?\bas\b\s*(?:not\s+)?(?:materialized\s+)?\(`,
    'gi',
  );
  let m = cteRe.exec(masked);
  while (m) {
    ctes.add(m[1].replace(/^["`[]|["`\]]$/g, '').toLowerCase());
    m = cteRe.exec(masked);
  }

  // What each parenthesis opens: a subquery (FROM is a table there) or an
  // expression such as EXTRACT(year FROM d), where it is not.
  const contextAt: boolean[] = [];
  const stack: boolean[] = [];
  for (let i = 0; i < masked.length; i += 1) {
    const c = masked[i];
    if (c === '(') {
      const after = masked.slice(i + 1, i + 40).trimStart();
      stack.push(/^(select|with|values|from)\b/i.test(after));
    } else if (c === ')') {
      stack.pop();
    }
    contextAt[i] = stack.length === 0 ? true : stack[stack.length - 1];
  }

  const refs: TableRef[] = [];
  const toParts = (name: string) =>
    (name.match(new RegExp(SEGMENT, 'g')) ?? []).map((p) =>
      p
        .replace(/^"|"$/g, '')
        .replace(/""/g, '"')
        .replace(/^[`[]|[`\]]$/g, ''),
    );
  const nameRe = new RegExp(
    String.raw`^\s*(${SEGMENT}(?:\s*\.\s*${SEGMENT}){0,2})`,
  );
  // After a table: an optional alias, then a comma for another table
  // (`FROM a x, b AS y`). Clause keywords end the list.
  const aliasRe = /^\s*(?:as\s+)?([A-Za-z_][\w$]*)/i;
  const re = new RegExp(
    String.raw`\b(?:from|join)\s+(?:lateral\s+|only\s+)?(${SEGMENT}(?:\s*\.\s*${SEGMENT}){0,2})`,
    'gi',
  );
  m = re.exec(masked);
  while (m) {
    const keywordAt = m.index;
    if (contextAt[keywordAt] !== false) {
      let name = m[1];
      let start = m.index + m[0].length - name.length;
      const isFromList = /^from/i.test(m[0]);
      // The first table, then (after FROM) each comma-separated one.
      for (;;) {
        let pos = start + name.length;
        if (masked.slice(pos).trimStart().startsWith('(')) break; // a function
        refs.push({ at: start, length: name.length, parts: toParts(name) });
        if (!isFromList) break;
        const alias = aliasRe.exec(masked.slice(pos));
        if (alias && !CLAUSE_WORDS.has(alias[1].toLowerCase())) {
          pos += alias[0].length;
        }
        const rest = masked.slice(pos);
        const comma = /^\s*,/.exec(rest);
        if (!comma) break;
        pos += comma[0].length;
        const mod = /^\s*(?:lateral|only)\s+/i.exec(masked.slice(pos));
        if (mod) pos += mod[0].length;
        const nextName = nameRe.exec(masked.slice(pos));
        // A subquery, or LATERAL and the like before a function call.
        if (!nextName || CLAUSE_WORDS.has(nextName[1].toLowerCase())) break;
        start = pos + nextName[0].length - nextName[1].length;
        [, name] = nextName;
      }
    }
    m = re.exec(masked);
  }
  return { refs, ctes };
}

/** Line and column in the page of an offset in a block's body. */
function bodyPosition(body: string, bodyStartLine: number, offset: number) {
  const before = body.slice(0, offset);
  const lineOffset = before.split('\n').length - 1;
  const lastNl = before.lastIndexOf('\n');
  return { line: bodyStartLine + lineOffset, column: offset - lastNl };
}

function checkSql(
  nodes: SqlNode[],
  index: LineIndex,
  options: DiagnoseOptions,
  out: PageDiagnostic[],
): void {
  const names = new Set(nodes.map((n) => n.name));
  const seen = new Map<string, SqlNode>();

  // Tables of the connection, for lookups.
  const tables =
    options.tables && options.tables.length > 0 ? options.tables : null;
  const byName = new Map<string, Set<string>>();
  const schemas = new Set<string>();
  tables?.forEach((t) => {
    const key = t.name.toLowerCase();
    const schema = (t.schema ?? '').toLowerCase();
    if (!byName.has(key)) byName.set(key, new Set());
    byName.get(key)!.add(schema);
    if (schema) schemas.add(schema);
  });
  const tableNames = Array.from(new Set(tables?.map((t) => t.name) ?? []));

  nodes.forEach((node) => {
    const fence = index.find(node.lineStart, /```\s*sql\s+([A-Za-z_]\w*)/i, 1);
    const closing = index.text(node.lineEnd).trim();
    const closed =
      node.lineEnd > node.lineStart && /^(`{3,}|~{3,})$/.test(closing);
    const bodyStartLine = node.lineStart + 1;
    const bodyEndLine = closed ? node.lineEnd - 1 : index.lines.length;
    const body = index.lines.slice(bodyStartLine - 1, bodyEndLine).join('\n');

    if (seen.has(node.name)) {
      out.push({
        severity: 'error',
        code: 'duplicate-query',
        message: `There is already a SQL block named "${node.name}" (line ${seen.get(node.name)!.lineStart})`,
        ...fence,
      });
    } else {
      seen.set(node.name, node);
    }

    if (!closed) {
      out.push({
        severity: 'error',
        code: 'unclosed-block',
        message: `SQL block "${node.name}" is never closed with \`\`\``,
        ...fence,
      });
    }
    if (body.trim() === '') {
      out.push({
        severity: 'error',
        code: 'empty-query',
        message: `SQL block "${node.name}" is empty`,
        ...fence,
      });
      return;
    }

    const at = (offset: number, length = 1) => {
      const start = bodyPosition(body, bodyStartLine, offset);
      return {
        line: start.line,
        column: start.column,
        endLine: start.line,
        endColumn: start.column + Math.max(1, length),
      };
    };

    const scan = scanSql(body);
    if (scan.unclosed) {
      const start = bodyPosition(body, bodyStartLine, scan.unclosed.at);
      out.push({
        severity: 'error',
        code: 'unclosed-sql',
        message: `This ${scan.unclosed.what} is never closed`,
        line: start.line,
        column: start.column,
        endLine: start.line,
        endColumn: index.text(start.line).length + 1,
      });
    }
    scan.unbalanced.forEach((u) =>
      out.push({
        severity: 'error',
        code: 'unbalanced-parens',
        message: u.message,
        ...at(u.at),
      }),
    );
    scan.semicolons.forEach((offset) =>
      out.push({
        severity: 'error',
        code: 'semicolon',
        message:
          'Remove the ";". Analytics runs each SQL block inside a subquery, so a block holds one query without ";"',
        ...at(offset),
      }),
    );

    // {{name}} references to other blocks (not in comments or quotes)
    const refRe = /\{\{\s*([A-Za-z_]\w*)\s*\}\}/g;
    let ref = refRe.exec(scan.executable);
    while (ref) {
      const target = ref[1];
      if (target === node.name) {
        out.push({
          severity: 'error',
          code: 'self-reference',
          message: `SQL block "${node.name}" refers to itself`,
          ...at(ref.index, ref[0].length),
        });
      } else if (!names.has(target)) {
        out.push({
          severity: 'error',
          code: 'missing-query',
          message: `There is no SQL block named "${target}".${didYouMean(
            closestMatch(target, names),
          )}`,
          ...at(ref.index, ref[0].length),
        });
      }
      ref = refRe.exec(scan.executable);
    }

    // Tables of the connected schema
    if (tables && !scan.unclosed) {
      const { refs, ctes } = tableRefs(scan.masked);
      refs.forEach((tableRef) => {
        const table = tableRef.parts[tableRef.parts.length - 1];
        const schema =
          tableRef.parts.length > 1
            ? tableRef.parts[tableRef.parts.length - 2].toLowerCase()
            : '';
        const key = table.toLowerCase();
        if (tableRef.parts.length === 1 && ctes.has(key)) return;
        if (PSEUDO_TABLES.has(key)) return;
        if (schema && (SYSTEM_SCHEMAS.has(schema) || !schemas.has(schema))) {
          // A schema the extraction did not include: cannot tell.
          return;
        }
        const known = byName.get(key);
        if (known && (!schema || known.has(schema))) return;
        const candidates = schema
          ? (tables ?? [])
              .filter((t) => (t.schema ?? '').toLowerCase() === schema)
              .map((t) => t.name)
          : tableNames;
        out.push({
          severity: 'error',
          code: 'unknown-table',
          message: `Unknown table "${tableRef.parts.join('.')}".${didYouMean(
            closestMatch(table, candidates),
          )}`,
          ...at(tableRef.at, tableRef.length),
        });
      });
    }

    // What the database said when the block ran
    const dbError = options.queryErrors?.[node.name];
    if (dbError) {
      const first = String(dbError).split('\n')[0].slice(0, 400);
      const firstBodyLine =
        bodyStartLine + body.split('\n').findIndex((l) => l.trim() !== '');
      out.push({
        severity: 'error',
        code: 'database-error',
        message: `The database rejected "${node.name}": ${first}`,
        ...index.lineRange(firstBodyLine),
      });
    }
  });
}

// ─── Page ────────────────────────────────────────────────────────────────────

/** Every problem on the page, in document order. */
export function diagnosePage(
  markdown: string,
  options: DiagnoseOptions = {},
): PageDiagnostic[] {
  const index = new LineIndex(markdown);
  const parsed = parsePage(markdown);
  const out: PageDiagnostic[] = [];

  // Unclosed and stray tags and logic blocks, from the parser.
  parsed.warnings.forEach((warning) => {
    const line = Math.max(1, warning.line || 1);
    out.push({
      severity: 'error',
      code: warning.code,
      message: warning.message,
      ...index.lineRange(line),
    });
  });

  const sqlNodes = collectSqlNodes(parsed.nodes);
  const queryNames = new Set(sqlNodes.map((n) => n.name));
  checkSql(sqlNodes, index, options, out);
  checkComponents(parsed.nodes, queryNames, index, out);

  // Loops between blocks ({{a}} reads b, b reads a).
  buildPageGraph(parsed.nodes)
    .errors.filter((e) => e.type === 'circular')
    .forEach((error) => {
      const node =
        sqlNodes.find((n) => n.name === error.blockName) ?? sqlNodes[0];
      if (!node) return;
      out.push({
        severity: 'error',
        code: 'circular-query',
        message: error.message,
        ...index.find(node.lineStart, /```\s*sql\s+([A-Za-z_]\w*)/i, 1),
      });
    });

  // {#if} and {#each} expressions
  const walk = (nodes: PageNode[]) =>
    nodes.forEach((node) => {
      if (node.type === 'if') {
        node.branches.forEach((b) => {
          if (b.condition !== undefined) {
            try {
              parseExpression(b.condition);
            } catch (error) {
              out.push({
                severity: 'error',
                code: 'bad-expression',
                message: `{#if ${b.condition}}: ${(error as Error).message}`,
                ...index.lineRange(node.line),
              });
            }
          }
          walk(b.children);
        });
      } else if (node.type === 'each') {
        try {
          parseExpression(node.expr);
        } catch (error) {
          out.push({
            severity: 'error',
            code: 'bad-expression',
            message: `{#each ${node.expr}}: ${(error as Error).message}`,
            ...index.lineRange(node.line),
          });
        }
        walk(node.children);
      } else if (node.type === 'component') {
        walk(node.children);
      }
    });
  walk(parsed.nodes);

  const unique = new Map<string, PageDiagnostic>();
  out.forEach((d) => {
    const key = `${d.line}:${d.column}:${d.code}:${d.message}`;
    if (!unique.has(key)) unique.set(key, d);
  });
  return Array.from(unique.values()).sort(
    (a, b) => a.line - b.line || a.column - b.column,
  );
}

/** Counts by severity. */
export function countDiagnostics(diagnostics: PageDiagnostic[]) {
  return diagnostics.reduce(
    (counts, d) => {
      // eslint-disable-next-line no-param-reassign
      counts[d.severity === 'error' ? 'errors' : 'warnings'] += 1;
      return counts;
    },
    { errors: 0, warnings: 0 },
  );
}
