/**
 * The published site of a connection (Plan 101a): one site, a sidebar section
 * per folder, user pages only, in the same order as the app.
 */
import { planStaticSite } from '../../../src/extensions/analytics/main/staticSitePlan';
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
});
