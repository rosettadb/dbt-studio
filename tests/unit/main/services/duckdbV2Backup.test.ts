import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import DuckDBBootstrap from '../../../../src/main/services/duckdb.service';
import { PRE_V2_BACKUP_DIRNAME } from '../../../../src/shared/duckdbVersion';

jest.mock('@duckdb/node-api', () => ({
  DuckDBInstance: { create: jest.fn() },
}));

let storedSettings: Record<string, unknown> = {};
const updateField = jest.fn(async (_key: string, updater: any) => {
  storedSettings = updater(storedSettings);
  return storedSettings;
});
jest.mock('../../../../src/main/database', () => ({
  __esModule: true,
  default: {
    getField: jest.fn(async () => storedSettings),
    updateField: (...args: any[]) => (updateField as any)(...args),
  },
}));

describe('DuckDBBootstrap.backupBeforeV2', () => {
  let dir: string;
  let dbPath: string;
  const backupFile = () => path.join(dir, PRE_V2_BACKUP_DIRNAME, 'main.duckdb');

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'duckdb-v2-backup-'));
    dbPath = path.join(dir, 'main.duckdb');
    storedSettings = {};
    updateField.mockClear();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await fs.remove(dir);
  });

  it('copies main.duckdb and its WAL once and sets the marker', async () => {
    await fs.writeFile(dbPath, 'v1 data');
    await fs.writeFile(`${dbPath}.wal`, 'v1 wal');

    await DuckDBBootstrap.backupBeforeV2(dbPath);

    expect(await fs.readFile(backupFile(), 'utf8')).toBe('v1 data');
    expect(
      await fs.readFile(
        path.join(dir, PRE_V2_BACKUP_DIRNAME, 'main.duckdb.wal'),
        'utf8',
      ),
    ).toBe('v1 wal');
    expect(storedSettings).toMatchObject({
      duckdbV2BackupDone: true,
      duckdbV2BackupPath: path.join(dir, PRE_V2_BACKUP_DIRNAME),
    });
  });

  it('skips when the marker is set', async () => {
    storedSettings = { duckdbV2BackupDone: true };
    await fs.writeFile(dbPath, 'data');
    await DuckDBBootstrap.backupBeforeV2(dbPath);
    expect(await fs.pathExists(backupFile())).toBe(false);
    expect(updateField).not.toHaveBeenCalled();
  });

  it('never overwrites an earlier backup when the marker was lost', async () => {
    await fs.outputFile(backupFile(), 'first copy');
    await fs.writeFile(dbPath, 'later data');
    await DuckDBBootstrap.backupBeforeV2(dbPath);
    expect(await fs.readFile(backupFile(), 'utf8')).toBe('first copy');
    expect(storedSettings).toMatchObject({ duckdbV2BackupDone: true });
  });

  it('marks a fresh install done without a backup', async () => {
    await DuckDBBootstrap.backupBeforeV2(dbPath);
    expect(storedSettings).toMatchObject({ duckdbV2BackupDone: true });
    expect(storedSettings.duckdbV2BackupPath).toBeUndefined();
  });

  it('does not block or set the marker when the copy fails', async () => {
    await fs.writeFile(dbPath, 'data');
    jest
      .spyOn(fs, 'copy')
      .mockRejectedValueOnce(new Error('disk full') as never);
    await expect(
      DuckDBBootstrap.backupBeforeV2(dbPath),
    ).resolves.toBeUndefined();
    expect(storedSettings.duckdbV2BackupDone).toBeUndefined();
    const metadata = await DuckDBBootstrap.getMetadata();
    expect(metadata.backupError).toBe('disk full');
  });
});
