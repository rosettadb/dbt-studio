import type {
  AnalyticsPage,
  AnalyticsTreeNode,
} from '../../../../extensionApi/studio/analyticsPagesTypes';
import {
  compareLibraryItems,
  type AnalyticsFolder,
} from '../../shared/analyticsLibrary';

function parseFrontmatter(markdown: string): Record<string, string | number> {
  const frontmatter: Record<string, string | number> = {};
  const lines = markdown.split('\n');
  if (lines.length > 0 && lines[0].trim() === '---') {
    let i = 1;
    while (i < lines.length && lines[i].trim() !== '---') {
      const line = lines[i].trim();
      const separatorIndex = line.indexOf(':');
      if (separatorIndex > 0) {
        const key = line.substring(0, separatorIndex).trim();
        const valueStr = line.substring(separatorIndex + 1).trim();
        // remove surrounding quotes if any
        const value = valueStr.replace(/^['"](.*)['"]$/, '$1');

        // try to parse as number
        if (!Number.isNaN(Number(value)) && value !== '') {
          frontmatter[key] = Number(value);
        } else {
          frontmatter[key] = value;
        }
      }
      i += 1;
    }
  }
  return frontmatter;
}

function formatLabel(segment: string): string {
  return segment
    .split(/[-_]/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * The Pages tree: folders (sections) with their pages, empty folders too.
 * A folder node has `pageId: null` and `routePath` `/<folder path>`; its
 * label is the folder's title. Order: VS Code explorer order at each level,
 * folders first, then pages, by name (see compareLibraryItems). The
 * published site uses the same order.
 */
export function buildAnalyticsTree(
  pages: AnalyticsPage[],
  folders: AnalyticsFolder[] = [],
): AnalyticsTreeNode[] {
  const rootNodes: AnalyticsTreeNode[] = [];
  const folderByRoute = new Map(folders.map((f) => [`/${f.path}`, f]));

  // Folders first, so empty ones show and pages find their titled folder.
  [...folders]
    .sort((a, b) => a.path.localeCompare(b.path))
    .forEach((folder) => {
      let level = rootNodes;
      let route = '';
      folder.path.split('/').forEach((segment) => {
        route += `/${segment}`;
        const thisRoute = route;
        let node = level.find((n) => n.routePath === thisRoute);
        if (!node) {
          const meta = folderByRoute.get(thisRoute);
          node = {
            label: meta?.title ?? formatLabel(segment),
            routePath: thisRoute,
            pageId: null,
            sidebarPosition: meta?.position,
            children: [],
          };
          level.push(node);
        }
        level = node.children;
      });
    });

  pages.forEach((page) => {
    const frontmatter = parseFrontmatter(page.markdownContent);
    const title =
      typeof frontmatter.title === 'string' ? frontmatter.title : null;
    const sidebarPosition =
      typeof frontmatter.sidebar_position === 'number'
        ? frontmatter.sidebar_position
        : undefined;
    const sidebarBadge =
      typeof frontmatter.sidebar_badge === 'string'
        ? frontmatter.sidebar_badge
        : undefined;

    // e.g. "/sales/sales-performance" -> ["sales", "sales-performance"]
    const segments = page.routePath.split('/').filter(Boolean);
    if (segments.length === 0) {
      // The index page ("/", index.md) sits at the top.
      rootNodes.push({
        label: title ?? page.title ?? 'Home',
        routePath: '/',
        pageId: page.id,
        sidebarPosition,
        sidebarBadge,
        children: [],
      });
      return;
    }

    let currentLevel = rootNodes;
    let currentPath = '';

    segments.forEach((segment, i) => {
      currentPath += `/${segment}`;
      const isLeaf = i === segments.length - 1;

      // Fix no-loop-func: use a block-scoped const for the closure
      const thisPath = currentPath;
      let existingNode = currentLevel.find(
        (node) => node.routePath === thisPath,
      );

      if (!existingNode) {
        const folderMeta = isLeaf ? undefined : folderByRoute.get(thisPath);
        existingNode = {
          label:
            isLeaf && title
              ? title
              : (folderMeta?.title ?? formatLabel(segment)),
          routePath: currentPath,
          pageId: isLeaf ? page.id : null,
          sidebarPosition: isLeaf ? sidebarPosition : folderMeta?.position,
          sidebarBadge: isLeaf ? sidebarBadge : undefined,
          children: [],
        };
        currentLevel.push(existingNode);
      } else if (isLeaf) {
        // If the node already exists (e.g. created as a folder) but now we found a page for it
        existingNode.pageId = page.id;
        if (title) existingNode.label = title;
        if (sidebarPosition !== undefined)
          existingNode.sidebarPosition = sidebarPosition;
        if (sidebarBadge !== undefined)
          existingNode.sidebarBadge = sidebarBadge;
      }

      currentLevel = existingNode.children;
    });
  });

  // Recursive sorter
  function sortNodes(nodes: AnalyticsTreeNode[]) {
    nodes.sort((a, b) =>
      compareLibraryItems(
        {
          title: a.label,
          position: a.sidebarPosition,
          isFolder: a.pageId === null || a.children.length > 0,
        },
        {
          title: b.label,
          position: b.sidebarPosition,
          isFolder: b.pageId === null || b.children.length > 0,
        },
      ),
    );

    nodes.forEach((node) => {
      if (node.children.length > 0) {
        sortNodes(node.children);
      }
    });
  }

  sortNodes(rootNodes);

  return rootNodes;
}
