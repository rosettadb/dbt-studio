/**
 * Publishing a site build to Rosetta Cloud: what goes into the zip, and
 * whether a new site is created or the connection's site is updated.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { setImmediate as nodeSetImmediate } from 'timers';
import AdmZip from 'adm-zip';

// The main process has it, jsdom does not; archiver needs it.
global.setImmediate = nodeSetImmediate;

const mockDb = {
  getStaticSiteState: jest.fn(),
  getPublishedSiteId: jest.fn(),
  setPublishedSiteId: jest.fn(),
};
const mockGetApiKey = jest.fn();

jest.mock('../../../../src/main/services/mainDatabase.service', () => ({
  __esModule: true,
  default: {
    getStaticSiteState: (...args: any[]) => mockDb.getStaticSiteState(...args),
    getPublishedSiteId: (...args: any[]) => mockDb.getPublishedSiteId(...args),
    setPublishedSiteId: (...args: any[]) => mockDb.setPublishedSiteId(...args),
  },
}));
jest.mock('../../../../src/main/services/rosettaCloud.service', () => ({
  __esModule: true,
  default: {
    getApiKey: () => mockGetApiKey(),
    isAuthenticated: async () => Boolean(await mockGetApiKey()),
  },
}));

// eslint-disable-next-line import/first
import {
  StaticSitePublishService,
  zipSite,
} from '../../../../src/extensions/analytics/main/staticSitePublish.service';

const CLOUD = 'https://cloud.rosettadb.io';
const site = {
  id: 's1',
  name: 'sales',
  url: `${CLOUD}/s/u1/sales/`,
  visibility: 'PRIVATE',
  blocked: false,
};
const answer = (status: number, body: unknown) =>
  ({ ok: status < 400, status, json: async () => body }) as Response;

const mockFetch = jest.fn();
let folder: string;

const write = (name: string, text: string) => {
  const file = path.join(folder, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

// Read from a file: AdmZip does not take jsdom's Buffer for a Node one.
const openZip = (zip: Buffer) => {
  const file = path.join(folder, 'result.zip');
  fs.writeFileSync(file, zip);
  return new AdmZip(file);
};

beforeEach(() => {
  jest.resetAllMocks();
  global.fetch = mockFetch;
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'publish-test-'));
  write('index.html', '<h1>site</h1>');
  write('assets/site.css', 'body{}');
  write('pages/sales.html', 'sales');
  mockGetApiKey.mockResolvedValue('key-1');
  mockDb.getStaticSiteState.mockResolvedValue({ lastBuildPath: folder });
  mockDb.getPublishedSiteId.mockResolvedValue(null);
});

afterEach(() => {
  fs.rmSync(folder, { recursive: true, force: true });
});

describe('zipSite', () => {
  it('takes the build only, not user files next to it or hidden files', async () => {
    write('.hidden/config', 'secret');
    write('README.md', 'mine');
    write('assets/.DS_Store', 'x');

    const zip = openZip(await zipSite(folder));

    expect(
      zip
        .getEntries()
        .filter((entry) => !entry.isDirectory)
        .map((entry) => entry.entryName)
        .sort(),
    ).toEqual(['assets/site.css', 'index.html', 'pages/sales.html']);
    expect(zip.getEntry('index.html')?.header.size).toBe(
      '<h1>site</h1>'.length,
    );
  });
});

describe('StaticSitePublishService.publish', () => {
  it('creates a site the first time and remembers it', async () => {
    mockFetch.mockResolvedValueOnce(answer(201, site));

    await expect(
      StaticSitePublishService.publish({ connectionId: 'c1', name: 'sales' }),
    ).resolves.toEqual(site);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe(`${CLOUD}/api/sites?name=sales`);
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer key-1');
    expect(openZip(init.body).getEntry('index.html')).not.toBeNull();
    expect(mockDb.setPublishedSiteId).toHaveBeenCalledWith('c1', 's1');
  });

  it('updates the site of the connection after that', async () => {
    mockDb.getPublishedSiteId.mockResolvedValue('s1');
    mockFetch
      .mockResolvedValueOnce(answer(200, { items: [site] }))
      .mockResolvedValueOnce(answer(200, site));

    await StaticSitePublishService.publish({ connectionId: 'c1' });

    expect(mockFetch.mock.calls[1][0]).toBe(
      `${CLOUD}/api/sites/s1/deployments`,
    );
    expect(mockDb.setPublishedSiteId).not.toHaveBeenCalled();
  });

  it('creates a new one when the remembered site is gone', async () => {
    mockDb.getPublishedSiteId.mockResolvedValue('old');
    mockFetch
      .mockResolvedValueOnce(answer(200, { items: [site] }))
      .mockResolvedValueOnce(answer(201, { ...site, id: 's2' }));

    await StaticSitePublishService.publish({ connectionId: 'c1', name: 'b' });

    expect(mockFetch.mock.calls[1][0]).toBe(`${CLOUD}/api/sites?name=b`);
    expect(mockDb.setPublishedSiteId).toHaveBeenCalledWith('c1', 's2');
  });

  it('passes on the answer of the cloud and remembers nothing on an error', async () => {
    mockFetch.mockResolvedValueOnce(
      answer(409, { error: 'You already have a site with this name' }),
    );

    await expect(
      StaticSitePublishService.publish({ connectionId: 'c1', name: 'sales' }),
    ).rejects.toThrow('You already have a site with this name');
    expect(mockDb.setPublishedSiteId).not.toHaveBeenCalled();
  });

  it('needs a build', async () => {
    mockDb.getStaticSiteState.mockResolvedValue(null);

    await expect(
      StaticSitePublishService.publish({ connectionId: 'c1', name: 'sales' }),
    ).rejects.toThrow('Build the static site first.');
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe('StaticSitePublishService.getPublished', () => {
  it('does not ask the cloud when signed out', async () => {
    mockDb.getPublishedSiteId.mockResolvedValue('s1');
    mockGetApiKey.mockResolvedValue(null);

    await expect(
      StaticSitePublishService.getPublished('c1'),
    ).resolves.toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
