/**
 * Which pages a connection's site publishes and how its sidebar reads
 * (Plan 101a). No Electron here, so tests and the build share it.
 */
import { isExamplePageId } from '../shared/examplePages';
import {
  compareLibraryItems,
  folderOfRoute,
  humanizeSegment,
  isPagePublished,
  pagePosition,
  type AnalyticsFolder,
} from '../shared/analyticsLibrary';
import type { AnalyticsPage } from '../../../extensionApi/studioMain/analyticsPagesTypes';
import {
  routeToSlug,
  type StaticNavNode,
  type StaticPageMeta,
} from './staticSiteTemplates';

export interface StaticSitePlan {
  /** Pages in sidebar order. */
  pages: StaticPageMeta[];
  nav: StaticNavNode[];
}

/**
 * The pages to publish (user pages only, not `published: false`) in the
 * order of the app's sidebar (folders first, then pages, by name), with a
 * section for each folder that holds pages.
 */
export function planStaticSite(
  allPages: AnalyticsPage[],
  folders: AnalyticsFolder[],
): StaticSitePlan {
  const pages = allPages.filter(
    (page) =>
      !isExamplePageId(page.id) && isPagePublished(page.markdownContent ?? ''),
  );
  const folderMeta = new Map(folders.map((f) => [f.path, f]));
  const folderTitle = (folderPath: string) =>
    folderMeta.get(folderPath)?.title ??
    humanizeSegment(folderPath.split('/').pop() ?? folderPath);

  type Draft = {
    section?: { path: string; title: string; position?: number };
    page?: AnalyticsPage;
    children: Draft[];
  };
  const root: Draft = { children: [] };
  // A section for each folder, at any depth, as in the app's sidebar.
  const sectionFor = (folderPath: string): Draft => {
    const segments = folderPath.split('/').filter(Boolean);
    let node = root;
    segments.forEach((_segment, i) => {
      const sectionPath = segments.slice(0, i + 1).join('/');
      let child = node.children.find((c) => c.section?.path === sectionPath);
      if (!child) {
        child = {
          section: {
            path: sectionPath,
            title: folderTitle(sectionPath),
            position: folderMeta.get(sectionPath)?.position,
          },
          children: [],
        };
        node.children.push(child);
      }
      node = child;
    });
    return node;
  };
  pages.forEach((page) => {
    sectionFor(folderOfRoute(page.routePath)).children.push({
      page,
      children: [],
    });
  });

  const order = (a: Draft, b: Draft) =>
    compareLibraryItems(
      a.page
        ? {
            title: a.page.title,
            position: pagePosition(a.page.markdownContent),
          }
        : {
            title: a.section!.title,
            position: a.section!.position,
            isFolder: true,
          },
      b.page
        ? {
            title: b.page.title,
            position: pagePosition(b.page.markdownContent),
          }
        : {
            title: b.section!.title,
            position: b.section!.position,
            isFolder: true,
          },
    );
  // VS Code explorer order, the same as the app's sidebar: folders, then pages.
  const sortDraft = (draft: Draft) => {
    draft.children.sort(order);
    draft.children.forEach(sortDraft);
  };
  sortDraft(root);

  const metas: StaticPageMeta[] = [];
  // Every page file name given so far: two pages never share a file, even
  // when a suffix makes one name match another page's own (`foo-2`).
  const usedSlugs = new Set<string>();
  // Each page's own name, which a suffix never takes from it.
  const ownSlugs = new Set(pages.map((page) => routeToSlug(page.routePath)));
  const toNav = (draft: Draft, trail: string[]): StaticNavNode[] =>
    draft.children.map((child): StaticNavNode => {
      if (child.page) {
        const base = routeToSlug(child.page.routePath);
        // A suffix never takes a name that is another page's own.
        let slug = usedSlugs.has(base) ? '' : base;
        if (!slug) {
          for (let n = 2; ; n += 1) {
            const candidate = `${base}-${n}`;
            if (!usedSlugs.has(candidate) && !ownSlugs.has(candidate)) {
              slug = candidate;
              break;
            }
          }
        }
        usedSlugs.add(slug);
        const meta: StaticPageMeta = {
          id: child.page.id,
          title: child.page.title,
          slug,
          routePath: child.page.routePath,
          breadcrumbs: trail,
        };
        metas.push(meta);
        return { kind: 'page', page: meta };
      }
      const { title, path: sectionPath } = child.section!;
      return {
        kind: 'section',
        title,
        path: sectionPath,
        children: toNav(child, [...trail, title]),
      };
    });
  const nav = toNav(root, []);
  return { pages: metas, nav };
}
