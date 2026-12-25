import fs from 'fs';
import path from 'path';
import type { TransferRun } from '../shared/transferTypes';

// The runs of the Transfer screen, on disk: one folder per run under the
// extension's own storage. The folder is also where the Rosetta CLI works
// for that run (its main.conf and the models it writes), so what a run did
// can be looked at afterwards.

const RUN_FILE = 'run.json';
const LOG_FILE = 'transfer.log';
/** Files with a secret in them, written for one run and removed when it ends. */
const SECRETS_FOLDER = 'secrets';
const RUN_ID = /^[a-z0-9][a-z0-9-]{5,39}$/;
/** The log of a run is shown in the window: keep what is read back bounded. */
const MAX_LOG_BYTES = 2 * 1024 * 1024;

/** An id for a new run: when it was made, and a few random characters. */
export const newRunId = (): string => {
  const random = Math.random().toString(36).slice(2, 8).padEnd(6, '0');
  return `${Date.now().toString(36)}-${random}`;
};

export class TransferRunStore {
  private readonly root: string;

  constructor(root: string) {
    this.root = root;
  }

  /** The folder of a run. Refuses an id that is not one this store made. */
  dirOf(runId: string): string {
    if (typeof runId !== 'string' || !RUN_ID.test(runId)) {
      throw new Error('Unknown transfer run');
    }
    return path.join(this.root, runId);
  }

  secretsDirOf(runId: string): string {
    return path.join(this.dirOf(runId), SECRETS_FOLDER);
  }

  async save(run: TransferRun): Promise<void> {
    const dir = this.dirOf(run.id);
    await fs.promises.mkdir(dir, { recursive: true });
    // Written next to the file and moved over it, so a reader never sees half a file.
    const file = path.join(dir, RUN_FILE);
    const temporary = `${file}.tmp`;
    await fs.promises.writeFile(
      temporary,
      JSON.stringify(run, null, 2),
      'utf8',
    );
    await fs.promises.rename(temporary, file);
  }

  async get(runId: string): Promise<TransferRun | undefined> {
    try {
      const text = await fs.promises.readFile(
        path.join(this.dirOf(runId), RUN_FILE),
        'utf8',
      );
      const run = JSON.parse(text) as TransferRun;
      return run && run.id === runId ? run : undefined;
    } catch {
      return undefined;
    }
  }

  /** Every run, newest first. A folder without a readable run is left out. */
  async list(): Promise<TransferRun[]> {
    let names: string[];
    try {
      names = await fs.promises.readdir(this.root);
    } catch {
      return [];
    }
    const runs = await Promise.all(
      names.filter((name) => RUN_ID.test(name)).map((name) => this.get(name)),
    );
    return runs
      .filter((run): run is TransferRun => Boolean(run))
      .sort((first, second) => second.createdAt - first.createdAt);
  }

  async delete(runId: string): Promise<void> {
    await fs.promises.rm(this.dirOf(runId), { recursive: true, force: true });
  }

  async appendLog(runId: string, lines: string[]): Promise<void> {
    if (lines.length === 0) return;
    await fs.promises.appendFile(
      path.join(this.dirOf(runId), LOG_FILE),
      `${lines.join('\n')}\n`,
      'utf8',
    );
  }

  /** The end of a run's log: at most the last 2 MB of it. */
  async readLog(runId: string): Promise<string[]> {
    const file = path.join(this.dirOf(runId), LOG_FILE);
    let handle: fs.promises.FileHandle | undefined;
    try {
      handle = await fs.promises.open(file, 'r');
      const { size } = await handle.stat();
      const start = Math.max(0, size - MAX_LOG_BYTES);
      const buffer = Buffer.alloc(size - start);
      await handle.read(buffer, 0, buffer.length, start);
      const lines = buffer.toString('utf8').split('\n');
      // The first line of a cut log is a part of a line.
      if (start > 0) lines.shift();
      if (lines[lines.length - 1] === '') lines.pop();
      return lines;
    } catch {
      return [];
    } finally {
      await handle?.close();
    }
  }

  /**
   * Writes a secret of a run into a file only the user can read, and
   * returns its path.
   */
  async writeSecret(
    runId: string,
    fileName: string,
    content: string,
  ): Promise<string> {
    const dir = this.secretsDirOf(runId);
    await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });
    const safeName = fileName.replace(/[^A-Za-z0-9._-]/g, '_');
    const file = path.join(dir, safeName);
    await fs.promises.writeFile(file, content, {
      encoding: 'utf8',
      mode: 0o600,
    });
    return file;
  }

  async removeSecrets(runId: string): Promise<void> {
    await fs.promises.rm(this.secretsDirOf(runId), {
      recursive: true,
      force: true,
    });
  }
}
