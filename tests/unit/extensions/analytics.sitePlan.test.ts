/**
 * The published site of a connection (Plan 101a): one site, a sidebar section
 * per folder, user pages only, in the same order as the app.
 */
import { planStaticSite } from '../../../src/extensions/analytics/main/staticSitePlan';
import {
  generatePageHtml,
  generateSiteShell,
  routeToHash,
  routeToSlug,
} from '../../../src/extensions/analytics/main/staticSiteTemplates';
import { buildAnalyticsTree } from '../../../src/extensions/analytics/renderer/utils/analyticsTree';
import { compareLibraryItems } from '../../../src/extensions/analytics/shared/analyticsLibrary';

const p = (id: string, title: string, routePath: string, extra = '') => ({
  id,
  connectionId: 'c',
  title,
  routePath,
  markdownContent: `---\ntitle: "${title}"\n${extra}---\n`,
  createdAt: '',
  updatedAt: '',
});

const pages = [
  p('1', 'Q4 Review', '/sales-reports/q4-review'),
  p('2', 'Pipeline', '/sales-reports/pipeline', 'sidebar_position: 1\n'),
  p('3', 'Headcount', '/human-resources/headcount'),
  p('4', 'Home', '/'),
  p('5', 'Draft', '/sales-reports/draft', 'published: false\n'),
  p('example:sales', 'Example', '/examples/sales'),
  p('6', 'EMEA', '/sales-reports/emea/overview'),
];
const folders = [
  { path: 'sales-reports', title: 'Sales reports' },
  { path: 'human-resources', title: 'Human resources' },
  { path: 'sales-reports/emea', title: 'EMEA' },
  { path: 'empty', title: 'Empty' },
];

describe('planStaticSite', () => {
  it('publishes user pages only, with a section per folder, in sidebar order', () => {
    const plan = planStaticSite(pages, folders);
    // Folders first, then pages, at every level (VS Code explorer order);
    // Pipeline has sidebar_position: 1, so it leads the pages of its folder.
    expect(plan.pages.map((m) => m.title)).toEqual([
      'Headcount',
      'EMEA',
      'Pipeline',
      'Q4 Review',
      'Home',
    ]);
    expect(
      plan.nav.map((n) => (n.kind === 'page' ? n.page.title : n.title)),
    ).toEqual(['Human resources', 'Sales reports', 'Home']);
    const sales = plan.nav[1];
    expect(
      sales.kind === 'section' &&
        sales.children.map((n) => (n.kind === 'page' ? n.page.title : n.title)),
    ).toEqual(['EMEA', 'Pipeline', 'Q4 Review']);
    expect(plan.pages.find((m) => m.title === 'EMEA')).toMatchObject({
      slug: 'sales-reports--emea--overview',
      breadcrumbs: ['Sales reports', 'EMEA'],
    });
    expect(plan.pages.find((m) => m.title === 'Home')?.slug).toBe('index');
  });

  it('orders the app sidebar the same way: folders, then pages', () => {
    const tree = buildAnalyticsTree(
      pages.filter((x) => !x.id.startsWith('example')),
      folders,
    );
    expect(tree.map((n) => n.label)).toEqual([
      'Empty',
      'Human resources',
      'Sales reports',
      'Home',
    ]);
    const sales = tree.find((n) => n.label === 'Sales reports')!;
    expect(sales.children.map((n) => n.label)).toEqual([
      'EMEA',
      'Pipeline',
      'Draft',
      'Q4 Review',
    ]);
  });

  it('sorts names like VS Code: case-insensitive, numbers by value', () => {
    const names = ['Page 10', 'banana', 'Page 2', 'Apple', 'page 1'];
    expect(
      [...names].sort((a, b) =>
        compareLibraryItems({ title: a }, { title: b }),
      ),
    ).toEqual(['Apple', 'banana', 'page 1', 'Page 2', 'Page 10']);
    expect(
      compareLibraryItems({ title: 'Zed', isFolder: true }, { title: 'Alpha' }),
    ).toBeLessThan(0);
  });

  it('keeps folders below the second level as sections of their own', () => {
    const plan = planStaticSite(
      [p('1', 'Report', '/a/b/c/report')],
      [{ path: 'a/b/c', title: 'Level C' }],
    );
    expect(plan.pages[0].breadcrumbs).toEqual(['A', 'B', 'Level C']);
    const c = (plan.nav[0] as any).children[0].children[0];
    expect(c).toMatchObject({
      kind: 'section',
      path: 'a/b/c',
      title: 'Level C',
    });
  });

  it('never gives two pages the same file', () => {
    const plan = planStaticSite(
      [p('1', 'A', '/foo'), p('2', 'B', '/foo!'), p('3', 'C', '/foo-2')],
      [],
    );
    const slugs = plan.pages.map((m) => m.slug);
    expect(new Set(slugs).size).toBe(3);
    // The page whose own name is foo-2 keeps it.
    expect(plan.pages.find((m) => m.title === 'C')?.slug).toBe('foo-2');
  });

  it('keeps page file names short for any route length', () => {
    const long = 'x'.repeat(90);
    const a = routeToSlug(`/${long}/${long}/${long}`);
    const b = routeToSlug(`/${long}/${long}/${long}y`);
    expect(a.length).toBeLessThanOrEqual(80);
    expect(a).not.toBe(b);
    expect(routeToSlug('/sales/q4-review')).toBe('sales--q4-review');
  });

  it('encodes routes in links so they read back the same', () => {
    expect(routeToHash('/growth%')).toBe('/growth%25');
    expect(decodeURIComponent(routeToHash('/sales%20north'))).toBe(
      '/sales%20north',
    );
    const plan = planStaticSite([p('1', 'Growth', '/growth%')], []);
    const html = generateSiteShell(plan.nav, plan.pages, {
      title: 'Site',
      builtAt: '2026-12-22T10:00:00.000Z',
    } as any);
    expect(html).toContain('href="#/growth%25"');
  });

  it('has no previous/next links on a page: the sidebar is the navigation', () => {
    const plan = planStaticSite([p('1', 'A', '/a'), p('2', 'B', '/b')], []);
    const html = generatePageHtml(
      plan.pages[0],
      { pageTitle: 'A', builtAt: '2026-12-22T10:00:00.000Z' } as any,
      { site: { title: 'Site', builtAt: '2026-12-22T10:00:00.000Z' } as any },
    );
    expect(html).not.toContain('class="pager"');
    expect(html).not.toContain('Previous');
    expect(html).not.toContain('>Next<');
    expect(html).toContain('Data as of publish time');
  });
});
