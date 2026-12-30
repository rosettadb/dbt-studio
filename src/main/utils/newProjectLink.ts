import type { NewProjectLink } from '../../types/ipc';

// A link on a website that starts a new project in Studio:
// rosetta://<id of a source of the New Project wizard>/<id of the item>.
// Any website can open one, so nothing but these two ids is taken from it.
const NEW_PROJECT_LINK =
  /^rosetta:\/\/([a-z0-9][a-z0-9-]{0,63})\/([a-z0-9][a-z0-9-]{0,63})\/?$/;

// Kept until a window asks for it: the link may be what starts Studio, long
// before there is one.
let waitingLink: NewProjectLink | null = null;

/** Keeps the link for the window. False when it is another kind of link. */
export const receiveNewProjectLink = (url: string): boolean => {
  const [, sourceId, itemId] = NEW_PROJECT_LINK.exec(url) ?? [];
  if (!sourceId) return false;
  waitingLink = { sourceId, itemId };
  return true;
};

/** The link that waits, once. */
export const takeNewProjectLink = (): NewProjectLink | null => {
  const link = waitingLink;
  waitingLink = null;
  return link;
};
