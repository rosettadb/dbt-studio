import type { HubProduct } from '../shared/hubTypes';

const HUB_API_URL = 'https://cloud.rosettadb.io/api/products';
const REQUEST_TIMEOUT_MS = 20_000;

const KNOWN_TYPES = ['dataset', 'pipeline', 'project'];

const productUrl = (id: string) => `${HUB_API_URL}/${encodeURIComponent(id)}`;

const fetchJson = async <T>(url: string): Promise<T> => {
  let response: Response;
  try {
    response = await fetch(url, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new Error(
      'Could not reach the Rosetta Hub. Check your internet connection.',
    );
  }
  if (response.status === 404) {
    throw new Error('This product is no longer on the Rosetta Hub.');
  }
  if (!response.ok) {
    throw new Error(`The Rosetta Hub answered with error ${response.status}.`);
  }
  return response.json();
};

export const getHubProduct = async (id: string): Promise<HubProduct> => {
  const product = await fetchJson<HubProduct>(productUrl(id));
  // The Hub may get kinds of products this version cannot create.
  if (!KNOWN_TYPES.includes(product.type)) {
    throw new Error(
      `This version of Studio can't create a project from "${product.name}". Update Studio and try again.`,
    );
  }
  if (product.download.kind === 'link') {
    throw new Error(
      `"${product.name}" can only be downloaded from its own page.`,
    );
  }
  return product;
};

/** Adds one to the product's public "Used" count. May fail unnoticed. */
export const countHubProductUse = (id: string): void => {
  fetch(`${productUrl(id)}/use`, { method: 'POST' }).catch(() => undefined);
};
