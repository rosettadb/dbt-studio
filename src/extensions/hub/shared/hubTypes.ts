/** The Hub's website, where the user picks a product. */
export const HUB_URL = 'https://cloud.rosettadb.io/products';

export type HubProductType = 'dataset' | 'pipeline' | 'project';

/** A product as the Hub's public API returns it; only what Studio uses. */
export interface HubProduct {
  id: string;
  type: HubProductType;
  name: string;
  /** The name a pipeline is saved under. */
  fileName: string | null;
  download: {
    /** "link" is only a page: there is nothing Studio can download. */
    kind: 'file' | 'zip' | 'files' | 'link';
    /** The file of a pipeline, the zip of a project. */
    url: string;
    /** The files of a dataset. */
    files?: Array<{ path: string; url: string }>;
  };
}

export interface CreateHubProjectRequest {
  productId: string;
  projectPath: string;
  connectionId?: string;
}
