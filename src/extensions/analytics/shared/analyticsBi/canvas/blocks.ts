/**
 * Canvas editing on the Markdown source (Plan 100).
 *
 * The canvas never keeps its own layout state. Every change is a text edit on
 * the page's Markdown, so the Markdown stays the single source of truth.
 * Pure functions only: no React, no I/O.
 */
import { parsePage } from '../parser';
import { scanTagAttributes } from '../parser/props';
import type { PageNode, RawProp, RawPropValue } from '../types';
import { canonicalPropName, getComponentSpec } from '../specs';

/** One top-level block of a page, as the canvas shows it. */
export interface CanvasBlock {
  index: number;
  kind: 'component' | 'sql' | 'markdown' | 'other';
  /** Tag name for component blocks. */
  tag?: string;
  /** First line of the block, 0-based, inclusive. */
  startLine: number;
  /** Line after the block, 0-based, exclusive. */
  endLine: number;
  /** Line of the block's opening tag or fence, 1-based (as the parser reports). */
  line: number;
}

function nodeLine(node: PageNode): number {
  return node.type === 'sql' ? node.lineStart : node.line;
}

function blockKind(node: PageNode): CanvasBlock['kind'] {
  if (node.type === 'component') return 'component';
  if (node.type === 'sql') return 'sql';
  if (node.type === 'markdown') return 'markdown';
  return 'other';
}

/**
 * Index of the line that closes the element opened on `start`, or -1 when it
 * is not found. A self-closing tag closes on its own line.
 */
function closingLineIndex(
  lines: string[],
  start: number,
  tokenPattern: RegExp,
): number {
  let depth = 0;
  for (let i = start; i < lines.length; i += 1) {
    const tokens = lines[i].match(tokenPattern) ?? [];
    for (let t = 0; t < tokens.length; t += 1) {
      const token = tokens[t];
      if (token.startsWith('</')) depth -= 1;
      else if (!token.endsWith('/>')) depth += 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Line after the element opening on `startLine` (0-based) closes. */
function componentEndLine(
  lines: string[],
  startLine: number,
  tag: string,
): number {
  const pattern = new RegExp(`</?${tag}(?![\\w.])[^>]*>`, 'g');
  const close = closingLineIndex(lines, startLine, pattern);
  return close >= startLine ? close + 1 : startLine + 1;
}

/**
 * Splits a page into its top-level blocks. Each block runs from its first line
 * up to the first line of the next block. Frontmatter stays above the first block.
 */
export function topLevelBlocks(markdown: string): CanvasBlock[] {
  const { nodes } = parsePage(markdown);
  const lines = markdown.split('\n');
  const totalLines = lines.length;
  const blocks: CanvasBlock[] = [];
  let previousEnd = 0;
  nodes.forEach((node, index) => {
    const line = nodeLine(node);
    const next = nodes[index + 1];
    // Blocks never overlap: a node that starts on the previous block's last line
    // begins after it, so each line belongs to exactly one block.
    const startLine = Math.max(line - 1, previousEnd);
    let endLine = next ? Math.max(nodeLine(next) - 1, startLine) : totalLines;
    if (node.type === 'component' && endLine === startLine) {
      // The next node starts on this element's own line (a single-line tag
      // such as <LastRefreshed />). Take the element's own lines instead of
      // an empty range, which would make the block impossible to remove.
      endLine = Math.min(
        totalLines,
        componentEndLine(lines, startLine, node.tag),
      );
    }
    blocks.push({
      index,
      kind: blockKind(node),
      tag: node.type === 'component' ? node.tag : undefined,
      startLine,
      endLine,
      line,
    });
    previousEnd = endLine;
  });
  return blocks;
}

/**
 * Moves one top-level block to a new position. `to` is the index the block
 * should have once moved. Lines outside the blocks (frontmatter) stay put.
 */
export function moveBlock(markdown: string, from: number, to: number): string {
  const blocks = topLevelBlocks(markdown);
  if (blocks.length === 0) return markdown;
  if (from < 0 || from >= blocks.length) return markdown;
  const target = Math.max(0, Math.min(blocks.length - 1, to));
  if (from === target) return markdown;

  const lines = markdown.split('\n');
  const head = lines.slice(0, blocks[0].startLine);
  const chunks = blocks.map((b) => lines.slice(b.startLine, b.endLine));
  const [moved] = chunks.splice(from, 1);
  chunks.splice(target, 0, moved);
  return [...head, ...chunks.flat()].join('\n');
}

/** Serialises one prop as it appears inside a tag. */
export function serializeProp(name: string, value: RawPropValue): string {
  if (value.kind === 'flag') return name;
  if (value.kind === 'expr') return `${name}={${value.source}}`;
  if (!/["\\]/.test(value.value)) return `${name}="${value.value}"`;
  return `${name}={${JSON.stringify(value.value)}}`;
}

/** Converts a value typed in the edit dialog into a prop value. */
export function propValueFor(
  tag: string,
  name: string,
  raw: string | number | boolean,
): RawPropValue | undefined {
  const spec = getComponentSpec(tag)?.props.find((p) => p.name === name);
  if (typeof raw === 'boolean') {
    return raw ? { kind: 'flag' } : { kind: 'expr', source: 'false' };
  }
  if (typeof raw === 'number') {
    return { kind: 'expr', source: String(raw) };
  }
  const text = raw.trim();
  if (text === '') return undefined;
  if (spec?.type === 'number') {
    const n = Number(text);
    return Number.isFinite(n) ? { kind: 'expr', source: String(n) } : undefined;
  }
  if (spec?.type === 'data') {
    // data={orders}: accept the name with or without braces.
    return { kind: 'expr', source: text.replace(/^\{\s*|\s*\}$/g, '') };
  }
  if (spec?.type === 'array' || spec?.type === 'object') {
    // Lists and objects are expressions: {["#236aa4","#45a1bf"]}, not a string.
    const inner = text.replace(/^\{(?=\s*[[{])|(?<=[\]}]\s*)\}$/g, '').trim();
    if (inner.startsWith('[') || inner.startsWith('{')) {
      return { kind: 'expr', source: inner };
    }
    return spec.type === 'array'
      ? {
          kind: 'expr',
          source: JSON.stringify(
            text
              .split(',')
              .map((v) => v.trim())
              .filter(Boolean),
          ),
        }
      : { kind: 'string', value: text };
  }
  if (spec?.type === 'column' || spec?.type === 'columns') {
    // A list stays an expression; a single name is a string, so names with
    // spaces or dashes work.
    return text.startsWith('[')
      ? { kind: 'expr', source: text }
      : { kind: 'string', value: text };
  }
  return { kind: 'string', value: text };
}

/**
 * Sets (or removes, when `value` is undefined) one prop on the component whose
 * opening tag starts on `line` (1-based). Rewrites only that opening tag.
 */
export function setComponentProp(
  markdown: string,
  line: number,
  name: string,
  value: RawPropValue | undefined,
): string {
  const lines = markdown.split('\n');
  const lineIndex = line - 1;
  if (lineIndex < 0 || lineIndex >= lines.length) return markdown;

  const lineStart = lines
    .slice(0, lineIndex)
    .reduce((n, l) => n + l.length + 1, 0);
  const tagMatch = /<([A-Za-z_][\w.]*)/.exec(lines[lineIndex]);
  if (!tagMatch) return markdown;
  const tag = tagMatch[1];
  const tagOpen = lineStart + tagMatch.index;
  const scan = scanTagAttributes(markdown, tagOpen + 1 + tag.length);
  if (!scan) return markdown;

  const canonicalTarget = canonicalPropName(tag, name) ?? name;
  const props: RawProp[] = scan.props.filter(
    (p) => (canonicalPropName(tag, p.name) ?? p.name) !== canonicalTarget,
  );
  if (value !== undefined) props.push({ name, value });
  const attrs = props.map((p) => ` ${serializeProp(p.name, p.value)}`).join('');
  // Keep the closing form the author used: `/>` for self-closing, `>` otherwise.
  const replacement = scan.selfClosing
    ? `<${tag}${attrs} />`
    : `<${tag}${attrs}>`;
  return markdown.slice(0, tagOpen) + replacement + markdown.slice(scan.end);
}

/** Range of the text between a component's opening and closing tags. */
function bodyRange(
  markdown: string,
  line: number,
): { start: number; end: number } | null {
  const lines = markdown.split('\n');
  const lineIndex = line - 1;
  if (lineIndex < 0 || lineIndex >= lines.length) return null;
  const lineStart = lines
    .slice(0, lineIndex)
    .reduce((n, l) => n + l.length + 1, 0);
  const tagMatch = /<([A-Za-z_][\w.]*)/.exec(lines[lineIndex]);
  if (!tagMatch) return null;
  const tag = tagMatch[1];
  const scan = scanTagAttributes(
    markdown,
    lineStart + tagMatch.index + 1 + tag.length,
  );
  if (!scan || scan.selfClosing) return null;
  const openOrClose = new RegExp(`</?${tag}(?![\\w.])`, 'g');
  openOrClose.lastIndex = scan.end;
  let depth = 1;
  let m = openOrClose.exec(markdown);
  while (m !== null) {
    if (m[0].startsWith('</')) {
      const closeEnd = markdown.indexOf('>', m.index + m[0].length);
      if (closeEnd < 0) return null;
      depth -= 1;
      if (depth === 0) return { start: scan.end, end: m.index };
      openOrClose.lastIndex = closeEnd + 1;
    } else {
      const inner = scanTagAttributes(markdown, m.index + m[0].length);
      if (!inner) return null;
      if (!inner.selfClosing) depth += 1;
      openOrClose.lastIndex = inner.end;
    }
    m = openOrClose.exec(markdown);
  }
  return null;
}

/** The text inside a block such as `<Markdown>…</Markdown>`, or null. */
export function getBlockText(markdown: string, line: number): string | null {
  const r = bodyRange(markdown, line);
  return r ? markdown.slice(r.start, r.end).replace(/^\n|\n$/g, '') : null;
}

/** Replaces the text inside a block such as `<Markdown>…</Markdown>`. */
export function setBlockText(
  markdown: string,
  line: number,
  text: string,
): string {
  const r = bodyRange(markdown, line);
  if (!r) return markdown;
  const body = text.includes('\n') ? `\n${text}\n` : text;
  return markdown.slice(0, r.start) + body + markdown.slice(r.end);
}

/** Appends a block at the end of the page, separated by a blank line. */
export function appendBlock(markdown: string, snippet: string): string {
  const trimmed = markdown.replace(/\s*$/, '');
  return `${trimmed}\n\n${snippet.trim()}\n`;
}

/**
 * Inserts a block so it sits at `index` (before the block that is there now).
 * An index past the last block appends instead.
 */
export function insertBlock(
  markdown: string,
  index: number,
  snippet: string,
): string {
  const blocks = topLevelBlocks(markdown);
  if (index < 0 || index >= blocks.length)
    return appendBlock(markdown, snippet);
  const lines = markdown.split('\n');
  const at = blocks[index].startLine;
  const lead = at > 0 && lines[at - 1].trim() !== '' ? [''] : [];
  lines.splice(at, 0, ...lead, ...snippet.trim().split('\n'), '');
  return lines.join('\n');
}

/** A SQL block named `name` that the components can read with data={name}. */
export function sqlBlock(name: string, sql: string): string {
  return [`\`\`\`sql ${name}`, sql.trim(), '```'].join('\n');
}

/** Removes the top-level block at `index`. */
export function removeBlock(markdown: string, index: number): string {
  const blocks = topLevelBlocks(markdown);
  const block = blocks[index];
  if (!block) return markdown;
  const lines = markdown.split('\n');
  lines.splice(block.startLine, block.endLine - block.startLine);
  return lines.join('\n');
}

function leadingSpace(text: string): string {
  return (text.match(/^\s*/) ?? [''])[0];
}

const SECTION_PLACEHOLDERS: ReadonlySet<string> = new Set([
  'Content goes here.',
  'Text or a component goes here.',
]);

/**
 * Removes starter placeholder lines (e.g. "Content goes here.") directly inside
 * the container `[parentIndex, endIndex]` and returns the adjusted insertion
 * index `at`.
 */
function stripDirectPlaceholders(
  lines: string[],
  parentIndex: number,
  endIndex: number,
  at: number,
): number {
  let depth = 0;
  const toRemove: number[] = [];
  for (let i = parentIndex + 1; i < endIndex; i += 1) {
    const trimmed = lines[i].trim();
    if (depth === 0 && SECTION_PLACEHOLDERS.has(trimmed)) {
      toRemove.push(i);
    } else {
      const tokens = lines[i].match(/<\/?[A-Z][\w.]*[^>]*>/g) ?? [];
      for (let t = 0; t < tokens.length; t += 1) {
        const tok = tokens[t];
        if (tok.startsWith('</')) depth = Math.max(0, depth - 1);
        else if (!tok.endsWith('/>')) depth += 1;
      }
    }
  }
  let nextAt = at;
  for (let k = toRemove.length - 1; k >= 0; k -= 1) {
    const idx = toRemove[k];
    lines.splice(idx, 1);
    if (idx < nextAt) nextAt -= 1;
  }
  return nextAt;
}

/**
 * Where a child goes inside the container opening at `parentIndex` (0-based):
 * before the child at `beforeIndex`, or at its end when that is null. Returns
 * the line to insert at, the container's closing line, and the indent for the
 * new lines, or null when the container cannot take children.
 */
function locateInside(
  lines: string[],
  parentIndex: number,
  parentTag: string,
  beforeIndex: number | null,
): { at: number; end: number; indent: string } | null {
  if (parentIndex < 0 || parentIndex >= lines.length) return null;
  const pattern = new RegExp(`</?${parentTag}(?![\\w.])[^>]*>`, 'g');
  const first = lines[parentIndex].match(pattern);
  if (!first || first[0].startsWith('</') || first[0].endsWith('/>')) {
    return null;
  }
  const end = closingLineIndex(lines, parentIndex, pattern);
  if (end <= parentIndex) return null;
  if (beforeIndex === null) {
    return {
      at: end,
      end,
      indent: `${leadingSpace(lines[parentIndex])}  `,
    };
  }
  if (beforeIndex <= parentIndex || beforeIndex >= end) return null;
  return { at: beforeIndex, end, indent: leadingSpace(lines[beforeIndex]) };
}

/**
 * Inserts `snippet` inside the container whose opening tag is on `parentLine`
 * (1-based), before the child starting on `beforeLine`, or at the end of its
 * children when `beforeLine` is null. Leaves the page unchanged when the
 * container cannot take children (self-closing, or opened and closed on one
 * line) or the line does not open `parentTag`.
 */
export function insertInside(
  markdown: string,
  parentLine: number,
  parentTag: string,
  beforeLine: number | null,
  snippet: string,
): string {
  const lines = markdown.split('\n');
  const parentIndex = parentLine - 1;
  const spot = locateInside(
    lines,
    parentIndex,
    parentTag,
    beforeLine === null ? null : beforeLine - 1,
  );
  if (!spot) return markdown;
  const at = stripDirectPlaceholders(lines, parentIndex, spot.end, spot.at);
  const body = snippet
    .trim()
    .split('\n')
    .map((line) => (line.trim() === '' ? '' : spot.indent + line));
  lines.splice(at, 0, ...body);
  return lines.join('\n');
}

/**
 * Moves the component opening on `fromLine` (1-based, with its children) inside
 * the container on `parentLine`, before the child on `beforeLine` (null: at the
 * end). Leaves the page unchanged when the target lies inside the moved element
 * or cannot take children.
 */
export function moveComponent(
  markdown: string,
  fromLine: number,
  tag: string,
  parentLine: number,
  parentTag: string,
  beforeLine: number | null,
): string {
  const lines = markdown.split('\n');
  const start = fromLine - 1;
  if (start < 0 || start >= lines.length) return markdown;
  const pattern = new RegExp(`</?${tag}(?![\\w.])[^>]*>`, 'g');
  const first = lines[start].match(pattern);
  if (!first || first[0].startsWith('</')) return markdown;
  const end = closingLineIndex(lines, start, pattern);
  if (end < start) return markdown;

  const parentIndex = parentLine - 1;
  const beforeIndex = beforeLine === null ? null : beforeLine - 1;
  const inside = (i: number) => i >= start && i <= end;
  if (inside(parentIndex) || (beforeIndex !== null && inside(beforeIndex))) {
    return markdown;
  }

  const count = end - start + 1;
  const moved = lines.slice(start, end + 1);
  const rest = [...lines.slice(0, start), ...lines.slice(end + 1)];
  // Lines below the removed element move up by its length.
  const shift = (i: number) => (i > end ? i - count : i);
  const shiftedParent = shift(parentIndex);
  const spot = locateInside(
    rest,
    shiftedParent,
    parentTag,
    beforeIndex === null ? null : shift(beforeIndex),
  );
  if (!spot) return markdown;

  const at = stripDirectPlaceholders(rest, shiftedParent, spot.end, spot.at);
  const sourceIndent = leadingSpace(lines[start]);
  const body = moved.map((line) => {
    if (line.trim() === '') return '';
    const relative = line.startsWith(sourceIndent)
      ? line.slice(sourceIndent.length)
      : line.trimStart();
    return spot.indent + relative;
  });
  rest.splice(at, 0, ...body);
  return rest.join('\n');
}

/**
 * Moves the top-level block at `fromIndex` inside the container on `parentLine`,
 * before the child on `beforeLine` (null: at the end). Used for non-component
 * blocks such as plain Markdown paragraphs.
 */
export function moveBlockInside(
  markdown: string,
  fromIndex: number,
  parentLine: number,
  parentTag: string,
  beforeLine: number | null,
): string {
  const blocks = topLevelBlocks(markdown);
  const block = blocks[fromIndex];
  if (!block) return markdown;

  const lines = markdown.split('\n');
  const start = block.startLine;
  const end = block.endLine - 1;
  const parentIndex = parentLine - 1;
  const beforeIndex = beforeLine === null ? null : beforeLine - 1;
  const inside = (i: number) => i >= start && i <= end;
  if (inside(parentIndex) || (beforeIndex !== null && inside(beforeIndex))) {
    return markdown;
  }

  const moved = lines.slice(start, block.endLine);
  while (moved.length > 0 && moved[moved.length - 1].trim() === '') {
    moved.pop();
  }
  if (moved.length === 0) return markdown;

  const count = block.endLine - start;
  const rest = [...lines.slice(0, start), ...lines.slice(block.endLine)];
  const shift = (i: number) => (i > end ? i - count : i);
  const shiftedParent = shift(parentIndex);
  const spot = locateInside(
    rest,
    shiftedParent,
    parentTag,
    beforeIndex === null ? null : shift(beforeIndex),
  );
  if (!spot) return markdown;

  const at = stripDirectPlaceholders(rest, shiftedParent, spot.end, spot.at);
  const nonEmptyIndents = moved
    .filter((line) => line.trim() !== '')
    .map((line) => leadingSpace(line).length);
  const commonIndent =
    nonEmptyIndents.length > 0 ? Math.min(...nonEmptyIndents) : 0;
  const body = moved.map((line) =>
    line.trim() === '' ? '' : spot.indent + line.slice(commonIndent),
  );
  // Keep dropped prose as its own Markdown paragraph when adjacent to existing prose.
  const isProseLine = (line: string | undefined): boolean => {
    if (!line) return false;
    const trimmed = line.trim();
    return trimmed !== '' && !trimmed.startsWith('<');
  };
  const beforeLineText = at > shiftedParent + 1 ? rest[at - 1] : undefined;
  const afterLineText = at < spot.end ? rest[at] : undefined;
  const lead = isProseLine(beforeLineText) ? [''] : [];
  const trail = isProseLine(afterLineText) ? [''] : [];
  rest.splice(at, 0, ...lead, ...body, ...trail);
  return rest.join('\n');
}

/**
 * Removes the component whose opening tag is on `line` (1-based), with its
 * children, up to its matching closing tag. Used for nested elements. Leaves
 * the page unchanged when no such tag starts on that line.
 */
export function removeComponentAt(
  markdown: string,
  line: number,
  tag: string,
): string {
  const lines = markdown.split('\n');
  const start = line - 1;
  if (start < 0 || start >= lines.length) return markdown;
  const tokenPattern = new RegExp(`</?${tag}(?![\\w.])[^>]*>`, 'g');
  const first = lines[start].match(tokenPattern);
  if (!first || first[0].startsWith('</')) return markdown;
  const end = closingLineIndex(lines, start, tokenPattern);
  if (end < 0) return markdown;
  lines.splice(start, end - start + 1);
  return lines.join('\n');
}
