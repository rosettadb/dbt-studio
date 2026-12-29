/**
 * Pieces of the Analytics Pages sidebar that need no React (Plan 101a):
 * titles in a duplicated page, routes for new pages, and the tree.
 */
import { withFrontmatterTitle } from '../../../src/extensions/analytics/renderer/utils/pageFrontmatter';
import { buildAnalyticsTree } from '../../../src/extensions/analytics/renderer/utils/analyticsTree';
import { uniqueRoute } from '../../../src/extensions/analytics/shared/analyticsLibrary';

const page = (id: string, title: string, routePath: string) => ({
  id,
  connectionId: 'c',
  title,
  routePath,
  markdownContent: `---\ntitle: "${title}"\n---\n`,
  createdAt: '',
  updatedAt: '',
});

describe('withFrontmatterTitle', () => {
  it('writes a title with $ signs as typed', () => {
    const out = withFrontmatterTitle(
      '---\ntitle: "Old"\n---\n# Body',
      '$& (copy)',
    );
    expect(out).toBe('---\ntitle: "$& (copy)"\n---\n# Body');
  });
});

describe('uniqueRoute', () => {
  it('still works when an old database route is not a valid file path', () => {
    const legacy = `/${'x'.repeat(121)}`;
    expect(uniqueRoute('/x', [legacy, '/x'])).toBe('/x-2');
    expect(uniqueRoute('/y', [legacy])).toBe('/y');
  });
});

describe('buildAnalyticsTree', () => {
  it('keeps a folder and a page with the same name apart', () => {
    const nodes = buildAnalyticsTree(
      [page('p1', 'Sales page', '/sales')],
      [{ path: 'sales', title: 'Sales' }],
    );
    expect(nodes).toHaveLength(2);
    const folder = nodes.find((n) => n.pageId === null);
    const leaf = nodes.find((n) => n.pageId === 'p1');
    expect(folder).toMatchObject({ label: 'Sales', routePath: '/sales' });
    expect(leaf).toMatchObject({ label: 'Sales page', routePath: '/sales' });
  });
});
