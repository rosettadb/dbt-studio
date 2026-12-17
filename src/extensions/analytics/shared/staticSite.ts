// Shared types for the Static Site build feature.
// Imported by both the renderer service/controller and the IPC handler.

export interface StaticSiteBuildOptions {
  connectionId: string;
  outputPath: string;
  overwrite: boolean;
}

export interface StaticSiteBuildResult {
  success: boolean;
  outputPath: string;
  pageCount: number;
  queryCount: number;
  error?: string;
}

export interface StaticSiteBuildProgress {
  phase: 'loading' | 'querying' | 'rendering' | 'writing' | 'done' | 'error';
  message: string;
  current?: number;
  total?: number;
}

export interface StaticSiteState {
  connectionId: string;
  lastBuildPath: string;
  lastBuildAt: string;
  lastBuildPageCount: number;
  lastBuildQueryCount: number;
}

export interface StaticSiteDeleteResult {
  success: boolean;
  error?: string;
}

/** A connection's site on Rosetta Cloud. */
export interface PublishedSite {
  id: string;
  name: string;
  url: string;
  visibility: 'PUBLIC' | 'PRIVATE';
  /** An administrator took the site offline. */
  blocked: boolean;
}

export interface StaticSitePublishOptions {
  connectionId: string;
  /** Name in the URL; needed for the first publish only. */
  name?: string;
}
