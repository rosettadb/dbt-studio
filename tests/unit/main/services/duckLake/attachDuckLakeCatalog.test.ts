import fs from 'fs';
import { CatalogAdapter } from '../../../../../src/main/services/duckLake/adapters/base.adapter';

jest.mock('@duckdb/node-api', () => ({
  DuckDBInstance: { create: jest.fn() },
}));

const attach = (
  connection: { run: jest.Mock },
  attachString: string,
  options?: { metadataFile?: string },
) =>
  (CatalogAdapter.prototype as any).attachDuckLakeCatalog.call(
    {},
    connection,
    attachString,
    'lake',
    '/data/',
    options,
  );

describe('attachDuckLakeCatalog', () => {
  let existsSpy: jest.SpyInstance;
  beforeEach(() => {
    existsSpy = jest.spyOn(fs, 'existsSync');
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it('asks for the DuckLake 1.0 spec and never migrates past it', async () => {
    const connection = { run: jest.fn().mockResolvedValue(undefined) };
    await attach(connection, 'ducklake:sqlite:/m.sqlite');
    expect(connection.run.mock.calls.map((c) => c[0])).toEqual([
      "ATTACH 'ducklake:sqlite:/m.sqlite' AS \"lake\" (DATA_PATH '/data/', AUTOMATIC_MIGRATION TRUE, DUCKLAKE_VERSION '1.0')",
      'USE "lake"',
    ]);
  });

  it('keeps a 1.1 catalog on 1.1 by attaching it without migration', async () => {
    const connection = {
      run: jest
        .fn()
        .mockRejectedValueOnce(
          new Error(
            "Invalid Input Error: DuckLake catalog version is '1.1', which is newer than the requested version '1.0'. Cannot downgrade a DuckLake catalog.",
          ),
        )
        .mockResolvedValue(undefined),
    };
    await attach(connection, 'ducklake:postgres:dbname=x');
    expect(connection.run.mock.calls[1][0]).toBe(
      "ATTACH 'ducklake:postgres:dbname=x' AS \"lake\" (DATA_PATH '/data/', AUTOMATIC_MIGRATION FALSE)",
    );
  });

  it('rethrows other attach errors without retrying', async () => {
    const connection = {
      run: jest.fn().mockRejectedValue(new Error('catalog version mismatch')),
    };
    await expect(attach(connection, 'ducklake:/m.ducklake')).rejects.toThrow(
      'catalog version mismatch',
    );
    expect(connection.run).toHaveBeenCalledTimes(1);
  });

  it('attaches an existing DuckDB catalog file first so it keeps its storage version', async () => {
    existsSpy.mockReturnValue(true);
    const connection = { run: jest.fn().mockResolvedValue(undefined) };
    await attach(connection, 'ducklake:/m.ducklake', {
      metadataFile: '/m.ducklake',
    });
    const sql = connection.run.mock.calls.map((c) => c[0]);
    expect(sql[0]).toBe(
      'ATTACH IF NOT EXISTS \'/m.ducklake\' AS "__ducklake_metadata_lake"',
    );
    expect(sql[1]).toContain("METADATA_CATALOG '__ducklake_metadata_lake'");
  });

  it('creates a new DuckDB catalog file readable by DuckDB 1.4+', async () => {
    existsSpy.mockReturnValue(false);
    const connection = { run: jest.fn().mockResolvedValue(undefined) };
    await attach(connection, 'ducklake:/new.ducklake', {
      metadataFile: '/new.ducklake',
    });
    expect(connection.run.mock.calls[0][0]).toBe(
      "ATTACH IF NOT EXISTS '/new.ducklake' AS \"__ducklake_metadata_lake\" (STORAGE_VERSION 'v1.4.0')",
    );
  });
});
