import fs from 'fs';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import AdmZip from 'adm-zip';
import { getHubProduct } from '../../../src/extensions/hub/main/hubCatalog';
import {
  download,
  resolveInside,
} from '../../../src/extensions/hub/main/hubDownload';
import { createProjectFromHub } from '../../../src/extensions/hub/main/hubProjects';
import { ProjectsService } from '../../../src/extensionApi/studioMain/projectsService';

jest.mock('../../../src/extensionApi/studioMain/projectsService', () => ({
  ProjectsService: {
    addProject: jest.fn(),
    addProjectFromVCS: jest.fn(),
    loadProjects: jest.fn(),
    removeProjectFromList: jest.fn(),
  },
}));

const API = 'https://cloud.rosettadb.io/api/products';
const addProject = ProjectsService.addProject as jest.Mock;
const addProjectFromVCS = ProjectsService.addProjectFromVCS as jest.Mock;
const loadProjects = ProjectsService.loadProjects as jest.Mock;
const removeProjectFromList =
  ProjectsService.removeProjectFromList as jest.Mock;
const fetchMock = jest.fn();

// jsdom has no Response: the parts of one that the Hub reads.
const reply = (body: string | Buffer, status = 200, location = '') => ({
  ok: status < 300,
  status,
  headers: { get: () => location || null },
  json: async () => JSON.parse(body.toString()),
  text: async () => body.toString(),
  arrayBuffer: async () => Buffer.from(body),
  body: Readable.toWeb(Readable.from([Buffer.from(body)])),
});

/** Answers of the fake internet, by address. */
let answers: Record<string, () => ReturnType<typeof reply>>;
let root: string;
let projectPath: string;

const redirect = (location: string) => () => reply('', 302, location);
const json = (body: unknown) => () => reply(JSON.stringify(body));
const requested = () => fetchMock.mock.calls.map(([url]) => String(url));
const read = (...parts: string[]) =>
  fs.readFileSync(path.join(projectPath, ...parts), 'utf8');

const dataset = {
  id: 'titanic',
  type: 'dataset',
  name: 'titanic',
  fileName: null,
  download: {
    kind: 'files',
    url: 'https://huggingface.co/datasets/titanic',
    files: [
      { path: 'train.csv', url: 'https://huggingface.co/train.csv' },
      { path: 'more/test.csv', url: 'https://huggingface.co/test.csv' },
    ],
  },
};
const pipeline = {
  id: 'basic-dbt',
  type: 'pipeline',
  name: 'Basic dbt',
  fileName: 'basic-dbt.yml',
  download: {
    kind: 'file',
    url: 'https://raw.githubusercontent.com/rosetta/basic-dbt.yml',
  },
};
const project = {
  id: 'jaffle-shop',
  type: 'project',
  name: 'Jaffle shop',
  fileName: null,
  download: { kind: 'zip', url: 'https://github.com/jaffle/archive/abc.zip' },
};

beforeEach(() => {
  jest.clearAllMocks();
  answers = {};
  fetchMock.mockImplementation(
    async (url: string, options?: { redirect?: string }) => {
      const response = answers[url]?.() ?? reply('', 404);
      const location = response.headers.get();
      // The real one follows redirects by itself, unless told not to.
      return location && options?.redirect !== 'manual'
        ? fetchMock(location)
        : response;
    },
  );
  loadProjects.mockResolvedValue([]);
  global.fetch = fetchMock;
  // jsdom has its own Uint8Array, so adm-zip would not take a Buffer for one.
  global.Uint8Array = Object.getPrototypeOf(Buffer.prototype).constructor;
  AbortSignal.timeout ??= () => new AbortController().signal;
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-test-'));
  projectPath = path.join(root, 'my_project');
  // Studio's own part, which makes the project's folder.
  addProject.mockImplementation(async (folder: string) => {
    fs.mkdirSync(folder, { recursive: true });
    return { id: '1', path: folder };
  });
  addProjectFromVCS.mockImplementation(async (body: { path: string }) => ({
    id: '1',
    path: body.path,
  }));
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('reading a product from the Hub', () => {
  it('returns the product', async () => {
    answers[`${API}/titanic`] = json(dataset);
    await expect(getHubProduct('titanic')).resolves.toEqual(dataset);
  });

  it.each([
    ['one that was removed', () => reply('', 404), /no longer/],
    ['a failing Hub', () => reply('', 503), /error 503/],
    [
      'a kind this version does not know',
      json({ ...dataset, type: 'app' }),
      /Update Studio/,
    ],
    [
      'one that is only a page',
      json({ ...dataset, download: { kind: 'link', url: 'https://x.y' } }),
      /only be downloaded from its own page/,
    ],
  ])('refuses %s', async (_name, answer, message) => {
    answers[`${API}/titanic`] = answer;
    await expect(getHubProduct('titanic')).rejects.toThrow(message);
  });

  it('says so without internet', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    await expect(getHubProduct('titanic')).rejects.toThrow(
      /Could not reach the Rosetta Hub/,
    );
  });
});

describe('downloads', () => {
  it.each([
    'https://example.com/a.csv',
    'http://github.com/a.zip',
    'https://github.com.example.com/a.zip',
    'file:///etc/passwd',
  ])('never asks %s', async (url) => {
    await expect(download(url)).rejects.toThrow(/does not download/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    'https://codeload.github.com/jaffle/zip/abc',
    'https://us.aws.cdn.hf.co/file',
    'https://cas-bridge.xethub.hf.co/file',
    'https://cdn-lfs.huggingface.co/file',
  ])('follows a redirect to %s', async (target) => {
    answers['https://github.com/a.zip'] = redirect(target);
    answers[target] = () => reply('content');
    const response = await download('https://github.com/a.zip');
    await expect(response.text()).resolves.toBe('content');
  });

  it('follows a redirect without a host', async () => {
    answers['https://huggingface.co/a/b.csv'] = redirect('/c/b.csv');
    answers['https://huggingface.co/c/b.csv'] = () => reply('content');
    const response = await download('https://huggingface.co/a/b.csv');
    await expect(response.text()).resolves.toBe('content');
  });

  it.each([
    'http://github.com/file',
    'https://example.com/file',
    'http://127.0.0.1/file',
    'https://cdn.hf.co.example.com/file',
    'https://fakehf.co/file',
  ])('never follows a redirect to %s', async (target) => {
    answers['https://github.com/a.zip'] = redirect(target);
    answers[target] = () => reply('secret');
    await expect(download('https://github.com/a.zip')).rejects.toThrow(
      /does not download/,
    );
    expect(requested()).toEqual(['https://github.com/a.zip']);
  });

  it.each([404, 503])(
    'does not follow the address that comes with error %s',
    async (status) => {
      answers['https://github.com/a.zip'] = () =>
        reply('', status, 'https://github.com/error-page');
      answers['https://github.com/error-page'] = () => reply('sorry');
      await expect(download('https://github.com/a.zip')).rejects.toThrow(
        `failed with error ${status}`,
      );
      expect(requested()).toEqual(['https://github.com/a.zip']);
    },
  );

  it('gives up on redirects that never end', async () => {
    answers['https://github.com/a'] = redirect('https://github.com/b');
    answers['https://github.com/b'] = redirect('https://github.com/a');
    // The fake one would go round forever without the limit.
    fetchMock.mockImplementation(async (url: string) => answers[url]());
    await expect(download('https://github.com/a')).rejects.toThrow(
      /too many redirects/,
    );
  });

  it('keeps files inside the project', () => {
    expect(resolveInside(root, 'a/b.csv')).toBe(path.join(root, 'a', 'b.csv'));
    ['../b.csv', 'a/../../b.csv', '', path.resolve(root, '..', 'b')].forEach(
      (file) => expect(() => resolveInside(root, file)).toThrow(/bad path/),
    );
  });
});

describe('creating a project from a product', () => {
  const create = (productId: string, connectionId?: string) =>
    createProjectFromHub({ productId, projectPath, connectionId });

  it('puts the files of a dataset in data/ of an Analytics project', async () => {
    answers[`${API}/titanic`] = json(dataset);
    answers['https://huggingface.co/train.csv'] = () => reply('a,b\n1,2');
    answers['https://huggingface.co/test.csv'] = () => reply('a,b\n3,4');

    await expect(create('titanic', 'pg-1')).resolves.toMatchObject({ id: '1' });

    expect(addProject).toHaveBeenCalledWith(
      projectPath,
      'pg-1',
      true,
      'analytics',
    );
    expect(read('data', 'train.csv')).toBe('a,b\n1,2');
    expect(read('data', 'more', 'test.csv')).toBe('a,b\n3,4');
    // The folder it downloaded to is gone.
    expect(fs.readdirSync(root)).toEqual(['my_project']);
    expect(fetchMock).toHaveBeenCalledWith(`${API}/titanic/use`, {
      method: 'POST',
    });
  });

  it('leaves nothing behind when a file of a dataset fails', async () => {
    answers[`${API}/titanic`] = json(dataset);
    answers['https://huggingface.co/train.csv'] = () => reply('a,b\n1,2');

    await expect(create('titanic')).rejects.toThrow(/failed with error 404/);

    expect(addProject).not.toHaveBeenCalled();
    expect(fs.readdirSync(root)).toEqual([]);
    expect(requested()).not.toContain(`${API}/titanic/use`);
  });

  it('refuses a dataset with a file that leads out of the project', async () => {
    answers[`${API}/titanic`] = json({
      ...dataset,
      download: {
        ...dataset.download,
        files: [{ path: '../../evil.csv', url: 'https://huggingface.co/x' }],
      },
    });
    await expect(create('titanic')).rejects.toThrow(/bad path/);
    expect(requested()).toEqual([`${API}/titanic`]);
    expect(addProject).not.toHaveBeenCalled();
  });

  it('puts a pipeline in rosetta/pipelines/ of a dbt project', async () => {
    answers[`${API}/basic-dbt`] = json(pipeline);
    answers[pipeline.download.url] = () => reply('steps: []');

    await create('basic-dbt');

    expect(addProject).toHaveBeenCalledWith(
      projectPath,
      undefined,
      true,
      'dbt',
    );
    expect(read('rosetta', 'pipelines', 'basic-dbt.yml')).toBe('steps: []');
  });

  it('unpacks a project without the folder GitHub puts it in', async () => {
    const zip = new AdmZip();
    zip.addFile('jaffle-abc/dbt_project.yml', Buffer.from('name: jaffle\n'));
    zip.addFile('jaffle-abc/models/a.sql', Buffer.from('select 1'));
    answers[`${API}/jaffle-shop`] = json(project);
    answers[project.download.url] = () => reply(zip.toBuffer());

    await create('jaffle-shop', 'pg-1');

    expect(read('dbt_project.yml')).toBe('name: jaffle\n');
    expect(read('models', 'a.sql')).toBe('select 1');
    expect(addProjectFromVCS).toHaveBeenCalledWith({
      path: projectPath,
      name: 'my_project',
      connectionId: 'pg-1',
    });
  });

  describe('when the folder it downloaded to cannot be removed', () => {
    let log: jest.SpyInstance;

    beforeEach(() => {
      const { rm } = fs.promises;
      jest.spyOn(fs.promises, 'rm').mockImplementation(async (...args) => {
        if (String(args[0]).includes('.rosetta-hub-')) throw new Error('EBUSY');
        return rm(...args);
      });
      log = jest.spyOn(console, 'error').mockImplementation(() => {});
      answers[`${API}/titanic`] = json(dataset);
      answers['https://huggingface.co/train.csv'] = () => reply('a');
      answers['https://huggingface.co/test.csv'] = () => reply('b');
    });

    afterEach(() => jest.restoreAllMocks());

    it('still returns the project', async () => {
      await expect(create('titanic')).resolves.toMatchObject({ id: '1' });
      expect(read('data', 'train.csv')).toBe('a');
      expect(log).toHaveBeenCalled();
    });

    it('still says why the project could not be created', async () => {
      addProject.mockRejectedValue(new Error('no connection'));
      await expect(create('titanic')).rejects.toThrow('no connection');
    });

    it('still says it when the project list cannot be read either', async () => {
      addProject.mockImplementation(async () => {
        loadProjects.mockRejectedValue(new Error('no database'));
        throw new Error('no connection');
      });
      await expect(create('titanic')).rejects.toThrow('no connection');
    });
  });

  describe('when it fails halfway', () => {
    const stale = { id: '0', path: 'the same folder, from before' };
    const zip = new AdmZip();
    zip.addFile('jaffle-abc/dbt_project.yml', Buffer.from('name: jaffle\n'));

    beforeEach(() => {
      stale.path = projectPath;
      loadProjects.mockResolvedValueOnce([stale]);
      answers[`${API}/titanic`] = json(dataset);
      answers['https://huggingface.co/train.csv'] = () => reply('a');
      answers['https://huggingface.co/test.csv'] = () => reply('b');
      answers[`${API}/basic-dbt`] = json(pipeline);
      answers[pipeline.download.url] = () => reply('steps: []');
      answers[`${API}/jaffle-shop`] = json(project);
      answers[project.download.url] = () => reply(zip.toBuffer());
    });

    it.each([
      ['titanic', 'data'],
      ['basic-dbt', 'rosetta'],
    ])(
      'removes the project of %s, whose files could not be added',
      async (productId, blocked) => {
        addProject.mockImplementation(async (folder: string) => {
          fs.mkdirSync(folder, { recursive: true });
          // A file where the folder has to come.
          fs.writeFileSync(path.join(folder, blocked), '');
          const saved = { id: '1', path: folder };
          loadProjects.mockResolvedValue([stale, saved]);
          return saved;
        });

        await expect(create(productId)).rejects.toThrow();

        expect(fs.readdirSync(root)).toEqual([]);
        expect(removeProjectFromList.mock.calls).toEqual([['1']]);
        expect(requested()).not.toContain(`${API}/${productId}/use`);
      },
    );

    it('removes a project saved in a subfolder of its repository', async () => {
      addProjectFromVCS.mockImplementation(async () => {
        const nested = path.join(projectPath, 'transform');
        const other = { id: '2', path: `${projectPath}_other` };
        loadProjects.mockResolvedValue([
          stale,
          { id: '1', path: nested },
          other,
        ]);
        throw new Error('no connection');
      });

      await expect(create('jaffle-shop')).rejects.toThrow('no connection');

      expect(fs.readdirSync(root)).toEqual([]);
      expect(removeProjectFromList.mock.calls).toEqual([['1']]);
    });

    it.each([
      ['titanic', 'https://huggingface.co/train.csv'],
      ['basic-dbt', pipeline.download.url],
      ['jaffle-shop', project.download.url],
    ])(
      'keeps files that came into the folder while %s was downloading',
      async (productId, url) => {
        const answer = answers[url];
        answers[url] = () => {
          fs.mkdirSync(projectPath);
          fs.writeFileSync(path.join(projectPath, 'mine.txt'), 'keep');
          return answer();
        };

        await expect(create(productId)).rejects.toThrow(/isn't empty/);

        expect(fs.readdirSync(root)).toEqual(['my_project']);
        expect(fs.readdirSync(projectPath)).toEqual(['mine.txt']);
        expect(addProject).not.toHaveBeenCalled();
        expect(addProjectFromVCS).not.toHaveBeenCalled();
      },
    );
  });

  it('never writes into a folder that has files', async () => {
    fs.mkdirSync(projectPath);
    fs.writeFileSync(path.join(projectPath, 'mine.txt'), 'keep');

    await expect(create('titanic')).rejects.toThrow(/isn't empty/);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(read('mine.txt')).toBe('keep');
  });
});
