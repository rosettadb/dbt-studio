/**
 * Static Site Template Generator (Plan 101a)
 *
 * One site per connection: `index.html` is the shell (header with the logo,
 * the site title, the published date and the light/dark switch; a sidebar
 * with one section per folder; breadcrumbs), and each page is its own HTML
 * file in `pages/`, shown in a frame. Addresses are `index.html#/<route>`, so
 * every page can be linked to. Pages embed their query results; the
 * analytics runtime bundle draws them.
 */

import type { StaticQuerySnapshot } from '../shared/analyticsBi';

export interface StaticPageMeta {
  id: string;
  title: string;
  /** File name in `pages/`, without `.html`. */
  slug: string;
  routePath: string;
  /** Titles of the folders the page is in, outermost first. */
  breadcrumbs?: string[];
}

/** One row of the site's sidebar. */
export type StaticNavNode =
  | { kind: 'page'; page: StaticPageMeta }
  | {
      kind: 'section';
      title: string;
      /** Folder path, for an id. */
      path: string;
      children: StaticNavNode[];
    };

export interface StaticSiteInfo {
  title: string;
  /** ISO time the site was built. */
  builtAt: string;
  /** `assets/logo.svg` was written. */
  hasLogo: boolean;
}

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

/** Neighbours of a page in sidebar order, and where it sits. */
export interface StaticPageNav {
  prev?: StaticPageMeta;
  next?: StaticPageMeta;
  site: StaticSiteInfo;
}

/** Where the viewer's light/dark choice is kept. */
export const THEME_STORAGE_KEY = 'rosetta-analytics-theme';
/** Message the shell sends a page when the theme changes. */
export const THEME_MESSAGE_TYPE = 'rosetta-analytics-theme';

// ─── HTML safety helpers ─────────────────────────────────────────────────────

function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** JSON that can sit inside a <script> element. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value, (_key, v) =>
    typeof v === 'bigint' ? Number(v) : v,
  )
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/** Converts an analytics page title or route into a URL-safe slug */
export function toSlug(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'page'
  );
}

/** Longest page file name, before `.html` (well under every file system's limit). */
const MAX_SLUG_LENGTH = 80;

/** A short, stable hash of a string (FNV-1a, 8 hex digits). */
function shortHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    // eslint-disable-next-line no-bitwise
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  // eslint-disable-next-line no-bitwise
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * The page file of a route: `/` → `index`, `/a/b-c` → `a--b-c`. A long route
 * is cut short and ends in a hash of the whole route, so the name stays
 * within file-name limits and still differs from other routes.
 */
export function routeToSlug(routePath: string): string {
  const segments = routePath.split('/').filter(Boolean).map(toSlug);
  const slug = segments.length ? segments.join('--') : 'index';
  if (slug.length <= MAX_SLUG_LENGTH) return slug;
  const head = slug.slice(0, MAX_SLUG_LENGTH - 9).replace(/-+$/, '');
  return `${head}-${shortHash(routePath)}`;
}

/** A route as it goes after `#` in a link: each segment URL-encoded. */
export function routeToHash(routePath: string): string {
  return routePath.split('/').map(encodeURIComponent).join('/');
}

/** Readable date for when JavaScript is off; the page replaces it. */
function fallbackDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

const FONT_STACK =
  "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

/**
 * Sets `data-theme` on <html> before anything paints: the viewer's saved
 * choice, else (on a page) the shell's `?theme=`, else the system setting.
 */
function themeBootScript(readQuery: boolean): string {
  return `<script>(function(){var t=null;${
    readQuery
      ? "try{t=new URLSearchParams(location.search).get('theme');}catch(e){}"
      : ''
  }if(t!=='light'&&t!=='dark'){try{t=localStorage.getItem('${THEME_STORAGE_KEY}');}catch(e){}}if(t!=='light'&&t!=='dark'){t=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}document.documentElement.setAttribute('data-theme',t);window.__ANALYTICS_THEME__=t;})();</script>`;
}

// Icons (Material Symbols paths), inline so the site needs no icon font.
const ICON = {
  menu: '<path d="M3 6h18v2H3zm0 5h18v2H3zm0 5h18v2H3z"/>',
  sun: '<path d="M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0-5 1.5 3h-3zm0 20-1.5-3h3zM2 12l3-1.5v3zm20 0-3 1.5v-3zM4.9 4.9l3.2 1-2.1 2.1zm14.2 14.2-3.2-1 2.1-2.1zM4.9 19.1l1-3.2 2.1 2.1zM19.1 4.9l-1 3.2-2.1-2.1z"/>',
  moon: '<path d="M12.3 2a9.9 9.9 0 0 0 0 20c4.3 0 8-2.7 9.4-6.6A8 8 0 0 1 12.3 2z"/>',
  page: '<path d="M6 2h9l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm8 1.5V8h4.5z"/>',
  chevron: '<path d="M9 6l6 6-6 6-1.4-1.4L12.2 12 7.6 7.4z"/>',
  prev: '<path d="M15.4 7.4 14 6l-6 6 6 6 1.4-1.4-4.6-4.6z"/>',
  next: '<path d="M8.6 16.6 10 18l6-6-6-6-1.4 1.4 4.6 4.6z"/>',
};
const svg = (path: string, cls = 'icon') =>
  `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${path}</svg>`;

/** Same mark the shell shows when the logo file is missing. */
const LOGO_FALLBACK =
  '<svg class="logo-mark" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="5" fill="currentColor" opacity=".15"/><path d="M7 17V7h5.2a3.3 3.3 0 0 1 .9 6.5L16 17h-2.6l-2.6-3.3H9.3V17zm2.3-5.2h2.8a1.4 1.4 0 0 0 0-2.8H9.3z" fill="currentColor"/></svg>';

function countPages(nodes: StaticNavNode[]): number {
  return nodes.reduce(
    (n, node) => n + (node.kind === 'page' ? 1 : countPages(node.children)),
    0,
  );
}

function renderNav(nodes: StaticNavNode[], depth = 0): string {
  const items = nodes
    .map((node) => {
      if (node.kind === 'page') {
        const { page } = node;
        return `<li><a class="nav-link" href="#${escapeHtml(routeToHash(page.routePath))}" data-route="${escapeHtml(page.routePath)}" title="${escapeHtml(page.title)}">${svg(ICON.page, 'icon nav-icon')}<span>${escapeHtml(page.title)}</span></a></li>`;
      }
      const count = countPages(node.children);
      return `<li><details class="nav-section depth-${Math.min(depth, 1)}" data-section="${escapeHtml(node.path)}" open><summary title="${escapeHtml(node.title)}">${svg(ICON.chevron, 'icon chevron')}<span class="section-title">${escapeHtml(node.title)}</span><span class="count">${count}</span></summary>${renderNav(node.children, depth + 1)}</details></li>`;
    })
    .join('');
  return `<ul class="nav-list">${items}</ul>`;
}

/** The site shell: header, sidebar sections, breadcrumbs and the page frame. */
export function generateSiteShell(
  nav: StaticNavNode[],
  pages: StaticPageMeta[],
  site: StaticSiteInfo,
): string {
  // The page the site opens on: the index page, else the first page at the
  // top level, else the first page of the first section.
  const home =
    pages.find((p) => p.routePath === '/') ??
    nav.find(
      (node): node is { kind: 'page'; page: StaticPageMeta } =>
        node.kind === 'page',
    )?.page ??
    pages[0];
  const siteData = {
    title: site.title,
    builtAt: site.builtAt,
    home: home?.routePath ?? null,
    pages: pages.map((p) => ({
      route: p.routePath,
      slug: p.slug,
      title: p.title,
      breadcrumbs: p.breadcrumbs ?? [],
    })),
  };
  const first = home;
  const logo = site.hasLogo
    ? `<img class="logo" src="assets/logo.svg" alt="Rosetta dbt Studio" width="28" height="28" />`
    : LOGO_FALLBACK;
  const published = `<time datetime="${escapeHtml(site.builtAt)}" data-published>${escapeHtml(fallbackDate(site.builtAt))}</time>`;

  return `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="generator" content="Rosetta dbt Studio" />
  <title>${escapeHtml(site.title)} · Analytics</title>
  ${themeBootScript(false)}
  <link rel="stylesheet" href="assets/site.css" />
  <script>window.__ANALYTICS_SITE__ = ${scriptJson(siteData)};</script>
</head>
<body>
  <div class="app">
    <header class="topbar">
      <button type="button" class="icon-btn menu-btn" aria-label="Show pages" aria-controls="sidebar" aria-expanded="false">${svg(ICON.menu)}</button>
      <a class="brand" href="#${escapeHtml(routeToHash(first?.routePath ?? '/'))}" title="${escapeHtml(site.title)}">
        <span class="logo-badge">${logo}</span>
        <span class="site-title">${escapeHtml(site.title)}</span>
      </a>
      <span class="topbar-spacer"></span>
      <span class="published-chip" title="Queries ran when the site was published">Published ${published}</span>
      <button type="button" class="icon-btn theme-toggle" aria-label="Switch to dark mode" title="Switch to dark mode">
        <span class="when-light">${svg(ICON.moon)}</span><span class="when-dark">${svg(ICON.sun)}</span>
      </button>
    </header>
    <div class="backdrop"></div>
    <nav id="sidebar" class="sidebar" aria-label="Pages">
      <div class="nav-scroll">
        <div class="nav-heading">Pages</div>
        ${renderNav(nav)}
      </div>
      <div class="sidebar-footer">
        <div>${pages.length} page${pages.length === 1 ? '' : 's'}</div>
        <div class="built-with">Built with Rosetta dbt Studio</div>
      </div>
    </nav>
    <main class="content">
      <div class="crumbbar">
        <ol class="breadcrumbs" aria-label="Breadcrumb"></ol>
      </div>
      <iframe id="page-frame" title="Analytics page" src="${first ? `pages/${escapeHtml(first.slug)}.html` : 'about:blank'}"></iframe>
    </main>
  </div>
  <script>
  (function () {
    var site = window.__ANALYTICS_SITE__;
    var root = document.documentElement;
    var frame = document.getElementById('page-frame');
    var crumbs = document.querySelector('.breadcrumbs');
    var toggle = document.querySelector('.theme-toggle');
    var menuBtn = document.querySelector('.menu-btn');
    var backdrop = document.querySelector('.backdrop');
    var byRoute = {};
    site.pages.forEach(function (p) { byRoute[p.route] = p; });
    var current = null;

    function theme() { return root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'; }
    function labelToggle() {
      var next = theme() === 'dark' ? 'light' : 'dark';
      toggle.setAttribute('aria-label', 'Switch to ' + next + ' mode');
      toggle.setAttribute('title', 'Switch to ' + next + ' mode');
    }
    function tellFrame() {
      try { frame.contentWindow.postMessage({ type: '${THEME_MESSAGE_TYPE}', mode: theme() }, '*'); } catch (e) {}
    }
    function setTheme(mode, remember) {
      root.setAttribute('data-theme', mode);
      if (remember) { try { localStorage.setItem('${THEME_STORAGE_KEY}', mode); } catch (e) {} }
      labelToggle();
      tellFrame();
    }
    toggle.addEventListener('click', function () { setTheme(theme() === 'dark' ? 'light' : 'dark', true); });
    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: dark)');
      var follow = function (e) {
        var saved = null;
        try { saved = localStorage.getItem('${THEME_STORAGE_KEY}'); } catch (err) {}
        if (saved !== 'light' && saved !== 'dark') setTheme(e.matches ? 'dark' : 'light', false);
      };
      if (mq.addEventListener) mq.addEventListener('change', follow); else if (mq.addListener) mq.addListener(follow);
    }
    labelToggle();
    frame.addEventListener('load', tellFrame);

    function setNav(open) {
      document.body.classList.toggle('nav-open', open);
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
    menuBtn.addEventListener('click', function () { setNav(!document.body.classList.contains('nav-open')); });
    backdrop.addEventListener('click', function () { setNav(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setNav(false); });

    function text(tag, value, cls) {
      var el = document.createElement(tag);
      if (cls) el.className = cls;
      el.textContent = value;
      return el;
    }
    function routeFromHash() {
      var h = '';
      try { h = decodeURIComponent(location.hash.replace(/^#/, '')); } catch (e) {}
      if (h && byRoute[h]) return h;
      return site.home;
    }
    function show(route) {
      var page = route && byRoute[route];
      if (!page) return;
      if (current !== route) {
        frame.src = 'pages/' + encodeURIComponent(page.slug) + '.html?theme=' + theme();
        current = route;
      }
      document.querySelectorAll('.nav-link').forEach(function (a) {
        var active = a.getAttribute('data-route') === route;
        a.classList.toggle('active', active);
        if (active) {
          a.setAttribute('aria-current', 'page');
          var d = a.closest('details');
          while (d) { d.open = true; d = d.parentElement && d.parentElement.closest('details'); }
          if (a.scrollIntoView) a.scrollIntoView({ block: 'nearest' });
        } else {
          a.removeAttribute('aria-current');
        }
      });
      crumbs.innerHTML = '';
      page.breadcrumbs.forEach(function (b) { crumbs.appendChild(text('li', b)); });
      crumbs.appendChild(text('li', page.title, 'crumb-current'));
      document.title = page.title + ' · ' + site.title;
      setNav(false);
    }
    window.addEventListener('hashchange', function () { show(routeFromHash()); });

    document.querySelectorAll('time[data-published]').forEach(function (el) {
      var d = new Date(el.getAttribute('datetime'));
      if (!isNaN(d.getTime())) {
        try { el.textContent = d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); }
        catch (e) { el.textContent = d.toLocaleString(); }
      }
    });
    show(routeFromHash());
  })();
  </script>
</body>
</html>`;
}

/** Generate the site.css asset for the shell layout */
export function generateSiteCSS(): string {
  return `/* Rosetta dbt Studio Analytics site */
:root, [data-theme="light"] {
  color-scheme: light;
  --bg: #f7f8fa;
  --surface: #ffffff;
  --surface-2: #f1f3f6;
  --text: #1b1f24;
  --muted: #5f6b7a;
  --border: #e3e7ec;
  --accent: #1565c0;
  --accent-soft: rgba(21, 101, 192, 0.10);
  --focus: rgba(21, 101, 192, 0.45);
  --shadow: 0 1px 2px rgba(16, 24, 40, 0.06);
}
[data-theme="dark"] {
  color-scheme: dark;
  --bg: #0f1115;
  --surface: #171a21;
  --surface-2: #1f232c;
  --text: #e6e9ef;
  --muted: #9aa4b2;
  --border: #2a2f3a;
  --accent: #90caf9;
  --accent-soft: rgba(144, 202, 249, 0.14);
  --focus: rgba(144, 202, 249, 0.5);
  --shadow: none;
}
*, *::before, *::after { box-sizing: border-box; }
html, body { height: 100%; margin: 0; }
body {
  font-family: ${FONT_STACK};
  font-size: 14px;
  background: var(--bg);
  color: var(--text);
  overflow: hidden;
  -webkit-font-smoothing: antialiased;
}
.icon { width: 20px; height: 20px; fill: currentColor; flex-shrink: 0; }
a { color: inherit; }
:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 6px; }

.app {
  display: grid;
  grid-template-columns: 272px minmax(0, 1fr);
  grid-template-rows: 56px minmax(0, 1fr);
  grid-template-areas: "top top" "side main";
  height: 100vh;
}

/* Header: fixed height, the title truncates and never covers the page */
.topbar {
  grid-area: top;
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  padding: 0 16px;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
  box-shadow: var(--shadow);
  z-index: 3;
}
.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 0 1 auto;
  text-decoration: none;
}
.logo-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  background: #ffffff;
  border: 1px solid var(--border);
  flex-shrink: 0;
  overflow: hidden;
  color: var(--accent);
}
.logo { width: 28px; height: 28px; object-fit: contain; }
.logo-mark { width: 24px; height: 24px; }
.site-title {
  font-size: 16px;
  font-weight: 600;
  letter-spacing: -0.01em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.topbar-spacer { flex: 1 1 0; min-width: 8px; }
.published-chip {
  flex-shrink: 0;
  font-size: 12px;
  color: var(--muted);
  padding: 4px 10px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface-2);
  white-space: nowrap;
}
.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  flex-shrink: 0;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: transparent;
  color: var(--text);
  cursor: pointer;
}
.icon-btn:hover { background: var(--surface-2); }
.menu-btn { display: none; }
[data-theme="light"] .when-dark, [data-theme="dark"] .when-light { display: none; }
.when-light, .when-dark { display: inline-flex; }

/* Sidebar: one section per folder */
.sidebar {
  grid-area: side;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--surface);
  border-right: 1px solid var(--border);
}
.nav-scroll { flex: 1; overflow-y: auto; padding: 12px 8px; }
.nav-heading {
  padding: 4px 10px 8px;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--muted);
}
.nav-list { list-style: none; margin: 0; padding: 0; }
.nav-list .nav-list { margin-left: 10px; padding-left: 8px; border-left: 1px solid var(--border); }
.nav-link {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  margin: 1px 0;
  border-radius: 8px;
  text-decoration: none;
  color: var(--text);
  min-width: 0;
}
.nav-link span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nav-icon { width: 16px; height: 16px; color: var(--muted); }
.nav-link:hover { background: var(--surface-2); }
.nav-link.active { background: var(--accent-soft); color: var(--accent); font-weight: 600; }
.nav-link.active .nav-icon { color: var(--accent); }
.nav-section { margin: 6px 0 2px; }
.nav-section > summary {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 8px;
  cursor: pointer;
  list-style: none;
  font-weight: 600;
  color: var(--text);
  user-select: none;
}
.nav-section > summary::-webkit-details-marker { display: none; }
.nav-section > summary:hover { background: var(--surface-2); }
.nav-section.depth-1 > summary { font-weight: 500; color: var(--muted); }
.chevron { width: 16px; height: 16px; color: var(--muted); transition: transform 0.15s; }
.nav-section[open] > summary .chevron { transform: rotate(90deg); }
.section-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.count {
  font-size: 11px;
  font-weight: 500;
  color: var(--muted);
  background: var(--surface-2);
  border-radius: 999px;
  padding: 1px 7px;
}
.sidebar-footer {
  padding: 12px 16px;
  border-top: 1px solid var(--border);
  font-size: 12px;
  color: var(--muted);
  line-height: 1.6;
}
.built-with { opacity: 0.8; }

/* Page area */
.content {
  grid-area: main;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  /* Same colour as the page itself, so the page doesn't sit on a darker band. */
  background: var(--surface);
}
.crumbbar {
  flex-shrink: 0;
  padding: 10px 24px;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
  min-width: 0;
}
.breadcrumbs {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 13px;
  color: var(--muted);
  min-width: 0;
  overflow: hidden;
}
.breadcrumbs li { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.breadcrumbs li + li::before { content: "/"; margin-right: 6px; opacity: 0.6; }
/* The page's own name stays readable; folder names give way first. */
.breadcrumbs .crumb-current { color: var(--text); font-weight: 500; flex: 0 0 auto; max-width: 60%; }
#page-frame { flex: 1; width: 100%; min-height: 0; border: 0; display: block; background: var(--surface); }

.backdrop { display: none; }

/* Narrow screens: the sidebar becomes a drawer */
@media (max-width: 860px) {
  .app { grid-template-columns: minmax(0, 1fr); grid-template-areas: "top" "main"; }
  .menu-btn { display: inline-flex; }
  .published-chip { display: none; }
  .sidebar {
    position: fixed;
    top: 56px;
    bottom: 0;
    left: 0;
    width: min(300px, 86vw);
    transform: translateX(-100%);
    transition: transform 0.2s ease;
    z-index: 5;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2);
  }
  body.nav-open .sidebar { transform: none; }
  body.nav-open .backdrop {
    display: block;
    position: fixed;
    inset: 56px 0 0 0;
    background: rgba(0, 0, 0, 0.35);
    z-index: 4;
  }
  .crumbbar { padding: 8px 16px; }
}

@media print {
  .topbar, .sidebar, .backdrop, .crumbbar { display: none !important; }
  .app { display: block; height: auto; }
  body { overflow: visible; background: #fff; }
  #page-frame { height: 100vh; }
}
`;
}

/** Styles of one page file (inside the frame). */
function pageCss(): string {
  return `:root, [data-theme="light"] { color-scheme: light; --bg: #f7f8fa; --surface: #ffffff; --text: #1b1f24; --muted: #5f6b7a; --border: #e3e7ec; --accent: #1565c0; }
[data-theme="dark"] { color-scheme: dark; --bg: #0f1115; --surface: #171a21; --text: #e6e9ef; --muted: #9aa4b2; --border: #2a2f3a; --accent: #90caf9; }
html, body { margin: 0; background: var(--surface); color: var(--text); font-family: ${FONT_STACK}; }
#root { max-width: 1280px; margin: 0 auto; padding: 24px 28px 8px; min-height: 60vh; }
.page-footer { max-width: 1280px; margin: 0 auto; padding: 8px 28px 32px; }
.pager { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 16px; }
.pager a {
  display: flex; align-items: center; gap: 10px; padding: 12px 14px; min-width: 0;
  border: 1px solid var(--border); border-radius: 10px; background: var(--surface);
  text-decoration: none; color: var(--text);
}
.pager a:hover { border-color: var(--accent); }
.pager .next { justify-content: flex-end; text-align: right; grid-column: 2; }
.pager .dir { display: block; font-size: 12px; color: var(--muted); }
.pager .name { display: block; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pager .text { min-width: 0; }
.pager svg { width: 18px; height: 18px; fill: currentColor; flex-shrink: 0; color: var(--muted); }
.page-meta { margin-top: 20px; font-size: 12px; color: var(--muted); text-align: center; }
@media (max-width: 600px) { #root { padding: 16px; } .page-footer { padding: 8px 16px 24px; } }
@media print {
  :root, [data-theme="dark"] { color-scheme: light; --bg: #fff; --surface: #fff; --text: #000; --muted: #444; --border: #ccc; }
  .pager { display: none; }
  #root { max-width: none; padding: 0; }
}`;
}

function pagerLink(page: StaticPageMeta, dir: 'prev' | 'next'): string {
  const icon = svg(dir === 'prev' ? ICON.prev : ICON.next, '');
  const label = `<span class="text"><span class="dir">${dir === 'prev' ? 'Previous' : 'Next'}</span><span class="name">${escapeHtml(page.title)}</span></span>`;
  return `<a class="${dir}" href="../index.html#${escapeHtml(routeToHash(page.routePath))}" target="_top">${dir === 'prev' ? icon + label : label + icon}</a>`;
}

/** Generate an individual analytics page HTML file */
export function generatePageHtml(
  page: StaticPageMeta,
  data: StaticPageData,
  nav?: StaticPageNav,
): string {
  const serialized = scriptJson(data);
  const escapedTitle = escapeHtml(data.pageTitle || page.title);
  const builtAt = nav?.site.builtAt ?? data.builtAt;
  const pager =
    nav && (nav.prev || nav.next)
      ? `<nav class="pager" aria-label="More pages">${nav.prev ? pagerLink(nav.prev, 'prev') : '<span></span>'}${nav.next ? pagerLink(nav.next, 'next') : ''}</nav>`
      : '';

  return `<!DOCTYPE html>
<html lang="en" data-theme="${data.themeMode === 'dark' ? 'dark' : 'light'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapedTitle}${nav ? ` · ${escapeHtml(nav.site.title)}` : ''}</title>
  ${themeBootScript(true)}
  <style>${pageCss()}</style>
</head>
<body>
  <div id="root"></div>
  <footer class="page-footer">
    ${pager}
    <div class="page-meta">Published <time datetime="${escapeHtml(builtAt)}" data-published>${escapeHtml(fallbackDate(builtAt))}</time> · Data as of publish time</div>
  </footer>

  <!-- Page Data (injected at build time) -->
  <script>window.__ANALYTICS_PAGE_DATA__ = ${serialized};</script>

  <!-- Analytics Runtime (self-contained bundle — React, MUI, Recharts all included) -->
  <script src="../assets/analytics-runtime.umd.js"></script>

  <!-- Mount -->
  <script>
    (function () {
      document.querySelectorAll('time[data-published]').forEach(function (el) {
        var d = new Date(el.getAttribute('datetime'));
        if (!isNaN(d.getTime())) {
          try { el.textContent = d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); }
          catch (e) { el.textContent = d.toLocaleString(); }
        }
      });
      var container = document.getElementById('root');
      if (typeof AnalyticsRuntime !== 'undefined' && AnalyticsRuntime.mount) {
        AnalyticsRuntime.mount(container, window.__ANALYTICS_PAGE_DATA__);
      } else {
        container.innerHTML = '<div style="padding:32px;color:#d32f2f">' +
          '<h2>Runtime Error</h2>' +
          '<p>The analytics runtime bundle could not be loaded. ' +
          'Make sure <code>assets/analytics-runtime.umd.js</code> is present.</p>' +
          '</div>';
      }
    })();
  </script>
</body>
</html>`;
}

/** Generate a fallback index.html that redirects to the first page */
export function generateIndexRedirect(firstSlug: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="refresh" content="0; url=pages/${firstSlug}.html">
  <title>Redirecting…</title>
</head>
<body>
  <p>Redirecting to <a href="pages/${firstSlug}.html">analytics pages</a>…</p>
</body>
</html>`;
}
