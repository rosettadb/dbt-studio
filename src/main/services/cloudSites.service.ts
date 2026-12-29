import { ROSETTA_CLOUD_BASE_URL } from '../utils/constants';
import RosettaCloudService from './rosettaCloud.service';

/** An analytics site published on Rosetta Cloud. */
export interface CloudSite {
  id: string;
  name: string;
  url: string;
  visibility: 'PUBLIC' | 'PRIVATE';
  /** An administrator took the site offline. */
  blocked: boolean;
}

/**
 * The signed-in user's published sites on Rosetta Cloud. The API key stays in
 * here: callers (the Analytics extension) only list and publish.
 */
export default class CloudSitesService {
  static async isSignedIn(): Promise<boolean> {
    return RosettaCloudService.isAuthenticated();
  }

  static async list(): Promise<CloudSite[]> {
    const body = await this.request('/api/sites', { method: 'GET' });
    return body.items ?? [];
  }

  /** Publishes a zip as a new site; it is public. */
  static async create(name: string, zip: Buffer): Promise<CloudSite> {
    return this.upload(`/api/sites?name=${encodeURIComponent(name)}`, zip);
  }

  /** Publishes a zip as the new version of a site; its visibility stays. */
  static async update(siteId: string, zip: Buffer): Promise<CloudSite> {
    return this.upload(
      `/api/sites/${encodeURIComponent(siteId)}/deployments`,
      zip,
    );
  }

  private static upload(path: string, zip: Buffer): Promise<CloudSite> {
    return this.request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/zip' },
      body: zip,
    });
  }

  private static async request(
    path: string,
    init: { method: string; headers?: Record<string, string>; body?: Buffer },
  ): Promise<any> {
    const apiKey = await RosettaCloudService.getApiKey();
    if (!apiKey) throw new Error('Connect Studio to Rosetta Cloud first.');

    const response = await fetch(
      `${ROSETTA_CLOUD_BASE_URL.replace(/\/$/, '')}${path}`,
      {
        ...init,
        headers: {
          ...init.headers,
          Accept: 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
      },
    );
    const body = await response.json().catch(() => null);
    if (response.ok && body) return body;
    if (response.status === 401) {
      throw new Error(
        'Rosetta Cloud did not accept the sign-in. Connect Studio to Rosetta Cloud again.',
      );
    }
    // What the cloud says is meant for the user (name taken, plan limits, ...).
    throw new Error(
      body?.error ?? `Rosetta Cloud answered with ${response.status}.`,
    );
  }
}
