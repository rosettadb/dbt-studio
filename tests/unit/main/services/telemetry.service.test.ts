import { EventEmitter } from 'events';
import fs from 'fs-extra';
import http from 'http';
import type { AddressInfo } from 'net';
import os from 'os';
import path from 'path';
import { gunzipSync } from 'zlib';
import type { TelemetrySession } from '../../../../src/types/telemetry';

// Runs the real recorder against a real folder and a real server on this
// computer; only Electron is replaced.

type Service =
  typeof import('../../../../src/main/services/telemetry.service').default;
type Received = { encoding?: string; sessions: TelemetrySession[] };

let userData: string;
let server: http.Server;
let serverUrl: string;
let received: Received[];
let answerStatus: number;
let isAnswering: boolean;
let now: number;
let isStudioInFront: boolean;
let storedValues: Map<string, unknown>;
let app: EventEmitter;
let powerMonitor: EventEmitter;
let netFetch: jest.Mock;

const post = (
  url: string,
  init: { headers: Record<string, string>; body: Buffer; signal: AbortSignal },
) =>
  new Promise((resolve, reject) => {
    const request = http.request(
      url,
      { method: 'POST', headers: init.headers },
      (response) => {
        response.resume();
        const status = response.statusCode ?? 0;
        resolve({ ok: status >= 200 && status < 300, status });
      },
    );
    request.on('error', reject);
    init.signal.addEventListener('abort', () =>
      request.destroy(new Error('timeout')),
    );
    request.end(init.body);
  });

/** A new start of Studio, on the same computer. */
const startStudio = (url = serverUrl, isPackaged = false): Service => {
  jest.resetModules();
  process.env.ROSETTA_TELEMETRY_URL = url;
  app = Object.assign(new EventEmitter(), {
    getPath: () => userData,
    getVersion: () => '2.0.0',
    isPackaged,
  });
  powerMonitor = new EventEmitter();
  jest.doMock('electron', () => ({
    app,
    powerMonitor,
    net: { fetch: netFetch },
    BrowserWindow: {
      getFocusedWindow: () => (isStudioInFront ? {} : null),
    },
  }));
  // The same one as here, so a test can let a write fail.
  jest.doMock('fs-extra', () => fs);
  jest.doMock('electron-store', () => ({
    __esModule: true,
    // The map has the get, set and delete of the real store.
    default: function Store() {
      return storedValues;
    },
  }));
  const service: Service =
    // eslint-disable-next-line global-require
    require('../../../../src/main/services/telemetry.service').default;
  service.start();
  return service;
};

const unsentFile = () => path.join(userData, 'telemetry', 'unsent.json');
const unsent = (): TelemetrySession[] =>
  fs.existsSync(unsentFile()) ? fs.readJsonSync(unsentFile()) : [];
const until = async (isDone: () => boolean) => {
  const start = performance.now();
  while (!isDone()) {
    if (performance.now() - start > 4_000) throw new Error('Waited too long');
    // eslint-disable-next-line no-await-in-loop
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });
  }
};
const pass = (seconds: number) => {
  now += seconds * 1000;
};

beforeEach(async () => {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'telemetry-'));
  received = [];
  netFetch = jest.fn(post);
  answerStatus = 204;
  isAnswering = true;
  isStudioInFront = true;
  storedValues = new Map([['lastVersion', '2.0.0']]);
  now = 1_800_000_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  // jsdom has no AbortSignal.timeout.
  (AbortSignal as any).timeout = (milliseconds: number) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), milliseconds).unref?.();
    return controller.signal;
  };
  server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      const body = Buffer.concat(chunks);
      const encoding = request.headers['content-encoding'];
      received.push({
        encoding,
        sessions: JSON.parse(
          (encoding === 'gzip' ? gunzipSync(body) : body).toString(),
        ),
      });
      if (isAnswering) response.writeHead(answerStatus).end();
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  serverUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});

afterEach(async () => {
  jest.restoreAllMocks();
  delete process.env.ROSETTA_TELEMETRY_URL;
  delete process.env.E2E_TESTING;
  server.closeAllConnections();
  await new Promise((resolve) => {
    server.close(resolve);
  });
  fs.removeSync(userData);
});

describe('what the user agreed to', () => {
  it('asks once, and records nothing before the answer', async () => {
    const service = startStudio();
    expect(service.getChoice().needsAnswer).toBe(true);
    service.setOpenTool('sql');
    pass(20);
    service.setOpenTool('home');
    service.recordError('main', new Error('x'));
    await service.close();
    expect(fs.existsSync(path.join(userData, 'telemetry'))).toBe(false);
    expect(received).toEqual([]);

    startStudio().setChoice({ usage: true, crash: true });
    expect(startStudio().getChoice().needsAnswer).toBe(false);
  });

  it('keeps and sends nothing after No thanks', async () => {
    const service = startStudio();
    service.setChoice({ usage: false, crash: false });
    service.setOpenTool('sql');
    service.recordError('main', new Error('x'));
    await service.close();
    expect(fs.readdirSync(path.join(userData, 'telemetry'))).toEqual([
      'choice.json',
    ]);
    expect(received).toEqual([]);
  });

  it('forgets the part that is turned off', () => {
    const service = startStudio();
    service.setChoice({ usage: true, crash: true });
    service.setChoice({ usage: true, crash: false });
    expect(unsent()[0].crash).toBeUndefined();
    expect(unsent()[0].usage).toBeDefined();
    service.setChoice({ usage: false, crash: false });
    expect(unsent()).toEqual([]);
  });

  it('does not send sessions left in the file once all is off', async () => {
    startStudio('').setChoice({ usage: true, crash: true });
    fs.writeJsonSync(path.join(userData, 'telemetry', 'choice.json'), {
      usage: false,
      crash: false,
    });
    await startStudio().close();
    expect(received).toEqual([]);
    expect(unsent()).toEqual([]);
  });

  it('is off in the end-to-end tests', () => {
    process.env.E2E_TESTING = 'true';
    expect(startStudio().getChoice().needsAnswer).toBe(false);
  });
});

describe('the installation id', () => {
  const idFile = () => path.join(userData, 'telemetry', 'installation.json');

  it('is the same in every run, and is sent', async () => {
    startStudio('').setChoice({ usage: true, crash: true });
    await startStudio('').close();
    const service = startStudio();
    await until(() => received.length === 1 && unsent().length === 1);
    await service.close();
    const sessions = received.flatMap((request) => request.sessions);
    expect(sessions).toHaveLength(3);
    expect(sessions[0].installationId).toMatch(/^[0-9a-f-]{36}$/);
    expect(new Set(sessions.map((run) => run.installationId)).size).toBe(1);
    expect(new Set(sessions.map((run) => run.sessionId)).size).toBe(3);
  });

  it('is not the id of the old tracker', () => {
    storedValues.set('clientId', 'old-id');
    startStudio('').setChoice({ usage: true, crash: false });
    expect(unsent()[0].installationId).not.toBe('old-id');
  });

  it('is there for crashes alone too, and never handed to the window', () => {
    const service = startStudio('');
    service.setChoice({ usage: false, crash: true });
    const { installationId } = unsent()[0];
    expect(installationId).toBeTruthy();
    expect(JSON.stringify(service.getChoice())).not.toContain(installationId);
  });

  it('goes once all is off, and is a new one after that', () => {
    const service = startStudio('');
    service.setChoice({ usage: true, crash: true });
    const before = unsent()[0].installationId;
    service.setChoice({ usage: true, crash: false });
    expect(unsent()[0].installationId).toBe(before);
    service.setChoice({ usage: false, crash: false });
    expect(fs.existsSync(idFile())).toBe(false);
    service.setChoice({ usage: true, crash: true });
    expect(unsent()[0].installationId).not.toBe(before);
  });

  it.each(['{"half', '{}', '{"installationId":""}', 'null'])(
    'is made again when its file is broken: %s',
    (content) => {
      startStudio('').setChoice({ usage: true, crash: true });
      fs.writeFileSync(idFile(), content);
      startStudio('');
      const [, latest] = unsent();
      expect(latest.installationId).toMatch(/^[0-9a-f-]{36}$/);
      expect(fs.readJsonSync(idFile()).installationId).toBe(
        latest.installationId,
      );
    },
  );
});

describe('what is recorded', () => {
  const windowOfStudio = new EventEmitter();
  let service: Service;
  beforeEach(() => {
    service = startStudio('');
    service.setChoice({ usage: true, crash: true });
  });

  it('counts a tool only while Studio is in front', () => {
    service.setOpenTool('sql');
    pass(20);
    isStudioInFront = false;
    app.emit('browser-window-blur');
    pass(300);
    isStudioInFront = true;
    app.emit('browser-window-focus');
    pass(5);
    powerMonitor.emit('suspend');
    pass(9_000);
    powerMonitor.emit('resume');
    service.setOpenTool('acme-payroll');
    pass(3);
    service.setOpenTool(null);
    expect(unsent()[0].usage?.secondsPerTool).toEqual({ sql: 25, other: 3 });
  });

  it('saves the time every 5 minutes, only while Studio is in front', () => {
    const setIntervalSpy = jest.spyOn(global, 'setInterval');
    service = startStudio('');
    const [everyFiveMinutes, milliseconds] = setIntervalSpy.mock.calls[0];
    expect(milliseconds).toBe(300_000);
    const latest = () => unsent().at(-1)?.usage;

    service.setOpenTool('sql');
    pass(300);
    everyFiveMinutes();
    expect(latest()).toMatchObject({
      secondsOpen: 300,
      secondsPerTool: { sql: 300 },
    });
    pass(300);
    everyFiveMinutes();
    expect(latest()?.secondsPerTool).toEqual({ sql: 600 });

    isStudioInFront = false;
    app.emit('browser-window-blur');
    const writtenBefore = fs.readFileSync(unsentFile(), 'utf8');
    pass(300);
    everyFiveMinutes();
    expect(fs.readFileSync(unsentFile(), 'utf8')).toBe(writtenBefore);
  });

  it('never keeps the message of an error, or a folder of the user', () => {
    const error = Object.assign(new Error('no table salaries'), {
      code: 'ENOENT',
      stack:
        'Error: no table salaries\n at x (C:\\Users\\Pat\\app\\src\\main\\services\\git.service.ts:12:3)',
    });
    service.recordError('main', error);
    service.recordError('main', error);
    service.recordError('window', { name: 'a b/c', code: 'C:\\Users\\Pat' });
    service.hideActionName('acme-payroll:sync');
    service.recordError('action', new TypeError('x'), 'acme-payroll:sync');
    service.recordError('action', new TypeError('x'), 'git:pull');
    service.endSession();
    const saved = JSON.stringify(unsent());
    expect(saved).not.toMatch(/salaries|Pat|acme/);
    expect(unsent()[0].crash?.errors).toEqual([
      {
        source: 'main',
        name: 'Error',
        code: 'ENOENT',
        place: 'src/main/services/git.service.ts:12',
        count: 2,
      },
      { source: 'window', name: 'Error', count: 1 },
      { source: 'action', name: 'TypeError', place: 'extension', count: 1 },
      { source: 'action', name: 'TypeError', place: 'git:pull', count: 1 },
    ]);
  });

  it.each([
    'Error: no file /work/src/main/salaries.csv:42\n    at open (node:fs:1:2)',
    'Error: bad\n/work/src/main/salaries.ts:42:1\n    at open (node:fs:1:2)',
    'Error: bad\n    at /work/src/main/salaries.csv:42:1',
    'Error: no file /salaries/main.js:1:2\n    at open (node:fs:1:2)',
  ])('takes no place from the message of an error: %j', (stack) => {
    service.recordError('window', { name: 'Error', stack });
    service.endSession();
    expect(unsent()[0].crash?.errors).toEqual([
      { source: 'window', name: 'Error', count: 1 },
    ]);
  });

  it('takes no place from a message that looks like a stack', () => {
    service.recordError(
      'main',
      new Error('bad\n    at /work/src/main/salaries.ts:42:1\n'),
    );
    service.endSession();
    expect(JSON.stringify(unsent())).not.toContain('salaries');
  });

  it.each([
    [
      'at async Git.pull (C:\\Users\\Pat Doe\\src\\main\\services\\git.service.ts:12:3)',
      'src/main/services/git.service.ts:12',
    ],
    ['at /home/pat/src/main/main.ts:7:1', 'src/main/main.ts:7'],
    [
      'at App (webpack-internal:///./src/renderer/App.tsx:5:9)',
      'src/renderer/App.tsx:5',
    ],
    [
      'at a (file:///C:/Users/Pat/app.asar/dist/renderer/renderer.js:2:48211)',
      'renderer.js:2:48211',
    ],
  ])('finds the place in Studio: %s', (line, place) => {
    service.recordError('window', {
      name: 'Error',
      message: 'x',
      stack: `Error: x\n    at open (node:fs:1:2)\n    ${line}\n    at z (node:a:1:2)`,
    });
    expect(unsent()[0].crash?.errors[0].place).toBe(place);
  });

  it('counts the time from when usage is turned on', () => {
    service.setChoice({ usage: false, crash: true });
    const { startedAt } = unsent()[0];
    pass(600);
    service.setChoice({ usage: true, crash: true });
    expect(unsent()[0].usage?.secondsOpen).toBe(0);
    pass(30);
    service.endSession();
    expect(unsent()[0].usage?.secondsOpen).toBe(30);
    expect(unsent()[0].startedAt).toBe(startedAt);
  });

  it('does not keep the name of an install it does not know', () => {
    service.recordInstall('install:acme-payroll', true, 1);
    service.recordInstall('install:dbt-charts', true, 1);
    expect(unsent()[0].usage?.installs.map(({ type }) => type)).toEqual([
      'other',
      'install:dbt-charts',
    ]);
  });

  it('records the setup and installs', () => {
    service.recordSetup('skipped');
    service.recordInstall('install:dbt', false, 6 * 60_000);
    expect(unsent()[0].usage).toMatchObject({
      isNewInstall: false,
      setup: 'skipped',
      installs: [
        { type: 'install:dbt', succeeded: false, duration: '5-15 min' },
      ],
    });
  });

  it.each([
    ['Windows', () => app.emit('browser-window-created', {}, windowOfStudio)],
    ['macOS and Linux', () => powerMonitor.emit('shutdown')],
  ])('does not take a shutdown of %s for a crash', (_name, shutDown) => {
    expect(unsent()[0].crash?.closedNormally).toBe(false);
    shutDown();
    windowOfStudio.emit('session-end');
    expect(unsent()[0].crash?.closedNormally).toBe(true);
  });
});

describe('versions', () => {
  it('tells an update from a new install, and drops the old id', () => {
    storedValues = new Map([
      ['lastVersion', '1.9.0'],
      ['clientId', 'abc'],
    ]);
    startStudio('').setChoice({ usage: true, crash: false });
    expect(unsent()[0].usage).toMatchObject({
      isNewInstall: false,
      updatedFrom: '1.9.0',
    });
    expect([...storedValues]).toEqual([['lastVersion', '2.0.0']]);

    storedValues.clear();
    fs.removeSync(path.join(userData, 'telemetry'));
    startStudio('').setChoice({ usage: true, crash: false });
    expect(unsent()[0].usage?.isNewInstall).toBe(true);
  });

  it.each([
    ['a new install', undefined, { isNewInstall: true }],
    ['an update', '1.9.0', { isNewInstall: false, updatedFrom: '1.9.0' }],
  ])(
    'still counts %s when the first start ended without an answer',
    async (_name, lastVersion, expected) => {
      storedValues = new Map(lastVersion ? [['lastVersion', lastVersion]] : []);
      await startStudio('').close();
      startStudio('').setChoice({ usage: true, crash: false });
      expect(unsent()[0].usage).toMatchObject(expected);

      startStudio('');
      const latest = unsent().at(-1)?.usage;
      expect(latest?.isNewInstall).toBe(false);
      expect(latest?.updatedFrom).toBeUndefined();
    },
  );

  it('counts an update once the user has answered before', () => {
    startStudio('').setChoice({ usage: true, crash: false });
    storedValues.set('lastVersion', '1.9.0');
    startStudio('');
    startStudio('');
    expect(unsent().map(({ usage }) => usage?.updatedFrom)).toEqual([
      undefined,
      '1.9.0',
      undefined,
    ]);
  });
});

describe('sending', () => {
  const agree = () => {
    const service = startStudio();
    service.setChoice({ usage: true, crash: true });
    return service;
  };

  it('sends once, when Studio closes, and keeps nothing after it', async () => {
    const service = agree();
    service.setOpenTool('sql');
    pass(20);
    service.setOpenTool('home');
    expect(received).toEqual([]);
    await Promise.all([service.close(), service.close()]);
    expect(received).toHaveLength(1);
    expect(received[0].encoding).toBeUndefined();
    expect(received[0].sessions).toMatchObject([
      {
        appVersion: '2.0.0',
        usage: { secondsPerTool: { sql: 20 } },
        crash: { closedNormally: true, errors: [] },
      },
    ]);
    expect(unsent()).toEqual([]);
  });

  it('sends to Rosetta Cloud from the installed Studio', async () => {
    netFetch.mockResolvedValue({ ok: true, status: 204 });
    const service = startStudio('', true);
    service.setChoice({ usage: true, crash: true });
    await service.close();
    expect(netFetch).toHaveBeenCalledTimes(1);
    expect(netFetch.mock.calls[0][0]).toBe(
      'https://cloud.rosettadb.io/api/telemetry/sessions',
    );
    expect(unsent()).toEqual([]);
  });

  it('sends nothing with npm start when no address is set', async () => {
    const service = startStudio('', false);
    service.setChoice({ usage: true, crash: true });
    await service.close();
    expect(netFetch).not.toHaveBeenCalled();
    expect(unsent()).toHaveLength(1);
  });

  it('uses the address that is set, in the installed Studio too', async () => {
    const service = startStudio(serverUrl, true);
    service.setChoice({ usage: true, crash: true });
    await service.close();
    expect(received).toHaveLength(1);
  });

  it('never sends the login of Rosetta Cloud along', async () => {
    await agree().close();
    expect(netFetch.mock.calls[0][1].credentials).toBe('omit');
  });

  it('sends a crashed session the next time Studio opens', async () => {
    agree();
    startStudio();
    await until(() => received.length === 1 && unsent().length === 1);
    expect(received[0].sessions).toHaveLength(1);
    expect(received[0].sessions[0].crash?.closedNormally).toBe(false);
    expect(unsent()[0].sessionId).not.toBe(received[0].sessions[0].sessionId);
  });

  it('does not send the earlier ones twice when closed right away', async () => {
    agree();
    const [earlier] = unsent();
    isAnswering = false;
    const service = startStudio();
    await until(() => received.length === 1);
    isAnswering = true;
    await service.close();
    expect(received).toHaveLength(2);
    const idsOf = ({ sessions }: Received) =>
      sessions.map(({ sessionId }) => sessionId);
    expect(idsOf(received[0])).toEqual([earlier.sessionId]);
    expect(idsOf(received[1])).toHaveLength(1);
    expect(idsOf(received[1])).not.toContain(earlier.sessionId);
    // Nobody answered for it yet, so it is kept.
    expect(unsent().map(({ sessionId }) => sessionId)).toEqual([
      earlier.sessionId,
    ]);
  });

  it('keeps the saved sessions when a write is cut off', () => {
    const service = agree();
    const before = unsent();
    const write = jest.spyOn(fs, 'writeJsonSync').mockImplementation((file) => {
      fs.writeFileSync(file, '[{"half');
      throw new Error('ENOSPC');
    });
    service.recordInstall('install:dbt', true, 1);
    expect(write).toHaveBeenCalled();
    expect(unsent()).toEqual(before);
    write.mockRestore();
    service.recordInstall('install:dbt', true, 1);
    expect(unsent()[0].usage?.installs).toHaveLength(2);

    service.setChoice({ usage: false, crash: false });
    expect(fs.readdirSync(path.join(userData, 'telemetry'))).toEqual([
      'choice.json',
    ]);
  });

  it('compresses a lot of data', async () => {
    const service = agree();
    for (let index = 0; index < 200; index += 1) {
      service.recordInstall('install:dbt', true, 1);
    }
    await service.close();
    expect(received[0].encoding).toBe('gzip');
    expect(received[0].sessions[0].usage?.installs).toHaveLength(200);
  });

  it('keeps the session when the server is down, fails or hangs', async () => {
    answerStatus = 503;
    await agree().close();
    expect(unsent()).toHaveLength(1);

    isAnswering = false;
    const start = performance.now();
    await startStudio().close();
    expect(performance.now() - start).toBeLessThan(3_000);
    expect(unsent()).toHaveLength(2);

    await startStudio('http://127.0.0.1:1/').close();
    expect(unsent()).toHaveLength(3);

    isAnswering = true;
    answerStatus = 204;
    received = [];
    startStudio();
    await until(() => received.length === 1 && unsent().length === 1);
    expect(received[0].sessions).toHaveLength(3);
  });

  it('drops what the server will never take', async () => {
    answerStatus = 400;
    await agree().close();
    expect(unsent()).toEqual([]);
  });

  it('keeps at most 20 sessions', async () => {
    startStudio('').setChoice({ usage: true, crash: true });
    for (let run = 0; run < 25; run += 1) {
      // eslint-disable-next-line no-await-in-loop
      await startStudio('').close();
    }
    expect(unsent()).toHaveLength(20);
  });

  it('throws away only the damaged sessions', () => {
    agree();
    const [whole] = unsent();
    fs.writeJsonSync(unsentFile(), [
      null,
      'text',
      { crash: { closedNormally: true, errors: null } },
      { ...whole, crash: { closedNormally: true, errors: null } },
      whole,
    ]);
    startStudio('');
    expect(unsent()).toHaveLength(2);
    expect(unsent()[0]).toEqual(whole);
  });

  it.each(['null', '{}', '{"half'])(
    'starts with a broken file: %s',
    (content) => {
      agree();
      fs.writeFileSync(unsentFile(), content);
      expect(() => startStudio()).not.toThrow();
      expect(unsent()).toHaveLength(1);
    },
  );
});
