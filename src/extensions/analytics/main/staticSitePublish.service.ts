/**
 * Publishes the static site built for a connection to Rosetta Cloud. Studio
 * remembers which cloud site belongs to a connection (separately from the
 * local build, which can be deleted), so publishing again updates that site.
 */

import fs from 'fs';
import path from 'path';
import archiver from 'archiver';
import CloudSitesService from '../../../extensionApi/studioMain/cloudSitesService';
import MainDatabaseService from '../../../extensionApi/studioMain/mainDatabaseService';
import type {
  PublishedSite,
  StaticSitePublishOptions,
} from '../shared/staticSite';

const isHidden = (name: string) =>
  name.split(/[\\/]/).some((part) => part.startsWith('.'));

/**
 * Zips what the build wrote: index.html, assets/ and pages/. The output
 * folder can also hold the user's own files (a git repository, CNAME,
 * README.md), which must not be published, nor hidden files (.DS_Store).
 */
export function zipSite(folder: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const archive = archiver('zip');
    const chunks: Buffer[] = [];
    archive.on('data', (chunk: Buffer) => chunks.push(chunk));
    archive.on('end', () => resolve(Buffer.concat(chunks)));
    archive.on('error', reject);
    archive.on('warning', reject);

    archive.file(path.join(folder, 'index.html'), { name: 'index.html' });
    ['assets', 'pages'].forEach((name) => {
      archive.directory(path.join(folder, name), name, (entry) =>
        isHidden(entry.name) ? false : entry,
      );
    });
    archive.finalize().catch(reject);
  });
}

export class StaticSitePublishService {
  /** The connection's site on Rosetta Cloud, or null if there is none. */
  static async getPublished(
    connectionId: string,
  ): Promise<PublishedSite | null> {
    const siteId = await MainDatabaseService.getPublishedSiteId(connectionId);
    if (!siteId || !(await CloudSitesService.isSignedIn())) return null;
    // Not in the list: deleted there, or published from another account.
    const sites = await CloudSitesService.list();
    return sites.find((site) => site.id === siteId) ?? null;
  }

  /** Publishes the last build: a new site, or a new version of the site. */
  static async publish({
    connectionId,
    name,
  }: StaticSitePublishOptions): Promise<PublishedSite> {
    const build = await MainDatabaseService.getStaticSiteState(connectionId);
    if (
      !build ||
      !fs.existsSync(path.join(build.lastBuildPath, 'index.html'))
    ) {
      throw new Error('Build the static site first.');
    }
    const published = await this.getPublished(connectionId);
    const zip = await zipSite(build.lastBuildPath);
    if (published) return CloudSitesService.update(published.id, zip);

    const site = await CloudSitesService.create(name ?? '', zip);
    await MainDatabaseService.setPublishedSiteId(connectionId, site.id);
    return site;
  }
}
