/**
 * The Analytics library of a connection on disk (Plan 101a): one Markdown file
 * per page under `userData/analytics/<connection-id>/`, folders as sections.
 * Pure helpers shared by the main process, the renderer and the site build.
 *
 * A page's route is its file path: `/` is `index.md`, `/sales-reports/q4` is
 * `sales-reports/q4.md`. A folder is a directory; its optional `_folder.md`
 * sets the title and position the sidebar and the published site show.
 */
import { parseFrontmatter } from './analyticsBi/parser';

/** A folder (section) of pages. `path` is relative, with `/`; never ''. */
export interface AnalyticsFolder {
  path: string;
  /** Title shown in the sidebar and the published site. */
  title: string;
  /** `sidebar_position` from `_folder.md`. */
  position?: number;
}

/** Where a connection's pages are kept. */
export interface AnalyticsStorageInfo {
  storage: 'files' | 'database';
  /** Folder of the connection's library (files only). */
  path?: string;
  /** Why the pages are still read from the database. */
  error?: string;
}

/** Optional file in a folder with its title and position. */
export const FOLDER_META_FILE = '_folder.md';
/** Hidden folder in each library: index of ids, migration state and report. */
export const LIBRARY_META_DIR = '.analytics';

// Control characters cannot be in a file name on any system.
// eslint-disable-next-line no-control-regex
const INVALID_SEGMENT_CHARS = /[\\/:*?"<>|\u0000-\u001f]/;

/** A name that can be a file or folder in the library. */
export function isValidSegment(segment: string): boolean {
  return (
    segment.length > 0 &&
    segment.length <= 120 &&
    segment !== '.' &&
    segment !== '..' &&
    !segment.startsWith('.') &&
    !segment.startsWith('_') &&
    !segment.endsWith(' ') &&
    !segment.endsWith('.') &&
    !INVALID_SEGMENT_CHARS.test(segment)
  );
}

/** A file or folder name for a title: `Sales Reports` → `sales-reports`. */
export function slugifySegment(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-+|-+$)/g, '')
      .slice(0, 80) || 'untitled'
  );
}

/** How a file or folder name reads: `sales-reports` → `Sales Reports`. */
export function humanizeSegment(segment: string): string {
  return segment
    .split(/[-_]/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * A folder path as stored: segments joined with `/`, no leading or trailing
 * slash. '' is the top of the library. Throws on a name that cannot be used.
 */
export function normalizeFolderPath(folderPath: string): string {
  const segments = folderPath.split(/[\\/]+/).filter(Boolean);
  segments.forEach((segment) => {
    if (!isValidSegment(segment)) {
      throw new Error(`"${segment}" cannot be used as a folder name`);
    }
  });
  return segments.join('/');
}

/** The segments of a route, checked. `/` has none. */
export function routeSegments(routePath: string): string[] {
  if (!routePath.startsWith('/')) {
    throw new Error('routePath must start with /');
  }
  const segments = routePath.split('/').filter(Boolean);
  segments.forEach((segment) => {
    if (!isValidSegment(segment)) {
      throw new Error(`"${segment}" cannot be used in a page path`);
    }
  });
  return segments;
}

/** The file of a route: `/` → `index.md`, `/a/b` → `a/b.md`. */
export function routeToRelPath(routePath: string): string {
  const segments = routeSegments(routePath);
  if (
    segments.length === 0 ||
    (segments.length === 1 && segments[0] === 'index')
  ) {
    return 'index.md';
  }
  return `${segments.join('/')}.md`;
}

/** The route of a file: `index.md` → `/`, `a/b.md` → `/a/b`. */
export function relPathToRoute(relPath: string): string {
  const withoutExt = relPath.replace(/\.md$/i, '');
  if (withoutExt === 'index') return '/';
  return `/${withoutExt}`;
}

/** The folder a page is in: `/a/b` → `a`, `/b` → ''. */
export function folderOfRoute(routePath: string): string {
  return routePath.split('/').filter(Boolean).slice(0, -1).join('/');
}

/** The last segment of a route: `/a/b` → `b`, `/` → `index`. */
export function routeName(routePath: string): string {
  const segments = routePath.split('/').filter(Boolean);
  return segments[segments.length - 1] ?? 'index';
}

/** A route in a folder: (`a`, `b`) → `/a/b`. */
export function joinRoute(folderPath: string, name: string): string {
  return `/${[folderPath, name].filter(Boolean).join('/')}`;
}

/**
 * A route any old row can be written to: each segment made into a valid
 * name. Used by the migration, whose routes were never checked this way.
 */
export function sanitizeRoute(routePath: string): string {
  const segments = (routePath || '/')
    .split(/[\\/]+/)
    .filter(Boolean)
    .map((segment) => {
      let clean = segment
        .replace(INVALID_SEGMENT_CHARS, '-')
        .replace(/^[._]+/, '')
        .replace(/[. ]+$/, '')
        .slice(0, 120);
      if (!isValidSegment(clean)) clean = slugifySegment(segment);
      return clean;
    });
  return `/${segments.join('/')}`;
}

/** The first free route like `route`: `/a/b`, `/a/b-2`, `/a/b-3`. */
export function uniqueRoute(
  routePath: string,
  taken: Iterable<string>,
): string {
  // Old database routes may not be valid file paths (pages still in the
  // database after a failed move): they still count, by their text.
  const keyOf = (route: string) => {
    try {
      return routeToRelPath(route);
    } catch {
      return `route:${route}`;
    }
  };
  const used = new Set(Array.from(taken, keyOf));
  if (!used.has(routeToRelPath(routePath))) return routePath;
  for (let n = 2; ; n += 1) {
    const candidate = `${routePath === '/' ? '/index' : routePath}-${n}`;
    if (!used.has(routeToRelPath(candidate))) return candidate;
  }
}

/** False when the page's frontmatter says `published: false`. */
export function isPagePublished(markdown: string): boolean {
  const value = parseFrontmatter(markdown ?? '').frontmatter.published;
  return (
    String(value ?? '')
      .trim()
      .toLowerCase() !== 'false'
  );
}

/** `sidebar_position` of a page, if it is a number. */
export function pagePosition(markdown: string): number | undefined {
  const raw = parseFrontmatter(markdown ?? '').frontmatter.sidebar_position;
  const n = raw === undefined || raw === '' ? NaN : Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

/** True when `inner` is `outer` or a folder inside it. */
export function isSameOrInside(inner: string, outer: string): boolean {
  return inner === outer || inner.startsWith(`${outer}/`);
}

// ─── Ordering shared by the sidebar and the published site ──────────────────

export interface OrderedItem {
  title: string;
  position?: number;
  /** Folders come before pages, like a file tree. */
  isFolder?: boolean;
}

const NAME_COLLATOR = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

/**
 * VS Code explorer order (`explorer.sortOrder: default`), at each level:
 * folders first, then pages, each by name, case-insensitive, with numbers
 * compared by value ("Page 2" before "Page 10"). A `sidebar_position` in a
 * page's or folder's frontmatter moves it ahead within its group.
 */
export function compareLibraryItems(a: OrderedItem, b: OrderedItem): number {
  if (Boolean(a.isFolder) !== Boolean(b.isFolder)) return a.isFolder ? -1 : 1;
  if (a.position !== undefined || b.position !== undefined) {
    if (a.position === undefined) return 1;
    if (b.position === undefined) return -1;
    if (a.position !== b.position) return a.position - b.position;
  }
  return (
    NAME_COLLATOR.compare(a.title, b.title) || a.title.localeCompare(b.title)
  );
}

/** Text of a `_folder.md` for a title (and position). */
export function folderMetaMarkdown(title: string, position?: number): string {
  const lines = [
    '---',
    `title: "${title.replace(/"/g, '\\"').replace(/\n/g, ' ')}"`,
  ];
  if (position !== undefined) lines.push(`sidebar_position: ${position}`);
  lines.push('---', '');
  return lines.join('\n');
}
