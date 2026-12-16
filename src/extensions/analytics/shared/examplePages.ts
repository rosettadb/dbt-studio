/**
 * The ids of the read-only example dashboards. The examples themselves are
 * bundled with the Analytics screen (`renderer/bi/examples`), not stored.
 */
export const EXAMPLE_ID_PREFIX = 'example:';

export function isExamplePageId(pageId: string | null | undefined): boolean {
  return Boolean(pageId && pageId.startsWith(EXAMPLE_ID_PREFIX));
}
