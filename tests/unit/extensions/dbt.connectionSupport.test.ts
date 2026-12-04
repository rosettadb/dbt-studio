import {
  connectorFromDefinition,
  registerConnector,
} from '../../../src/connections/core/connectorRegistry.main';
import { completeExtensionDescriptor } from '../../../src/connections/registry.shared';
import { getConnectionSupport } from '../../../src/extensions/dbt/main/runtime/connectionSupport';
import {
  dbtFactsOfConnection,
  listDeclaredAdapterPackages,
} from '../../../src/extensions/dbt/main/runtime/declaredAdapters';
import { DbtCoreVersionService } from '../../../src/extensions/dbt/main/runtime/dbtCoreVersion.service';

// The runtime service runs pip; here its answers are given.
jest.mock(
  '../../../src/extensions/dbt/main/runtime/dbtCoreVersion.service',
  () => ({
    DbtCoreVersionService: {
      getAdapterCapability: jest.fn(),
      getInstalledPackages: jest.fn(),
    },
  }),
);
jest.mock('../../../src/main/services/secureStorage.service', () => ({
  __esModule: true,
  default: {},
}));

const service = DbtCoreVersionService as unknown as {
  getAdapterCapability: jest.Mock;
  getInstalledPackages: jest.Mock;
};

// A database of an extension, registered the way the extension host does.
const register = (
  type: string,
  displayName: string,
  dbt?: Record<string, unknown>,
) =>
  registerConnector(
    connectorFromDefinition({
      descriptor: completeExtensionDescriptor({
        type,
        displayName,
        capabilities: { dbt: !!dbt },
      }),
      validate: async () => undefined,
      test: async () => true,
      query: async () => ({ success: true }) as any,
      extractSchema: async () => ({ tables: [] }),
      integrations: dbt ? { 'rosetta.dbt': dbt } : undefined,
    }),
  );

const v1 = { installed: true, engine: 'v1' as const };
const v2 = { installed: true, engine: 'v2' as const };
const supported = {
  canExecute: true,
  notes: 'dbt Core v1 uses separately installed Python adapter packages.',
};
const unsupported = {
  canExecute: false,
  notes: 'Switch to dbt Core v1 for this project.',
};

let removers: Array<() => void> = [];
const add = (...args: Parameters<typeof register>) =>
  removers.push(register(...args));

beforeEach(() => {
  service.getAdapterCapability.mockReset();
  service.getInstalledPackages.mockReset();
});
afterEach(() => {
  removers.forEach((remove) => remove());
  removers = [];
});

describe('dbt and the databases of extensions', () => {
  it('lists the adapter packages they declared, once each, and only real package names', () => {
    add('acmedb', 'AcmeDB', {
      adapterType: 'acmedb',
      adapterPackage: 'dbt-acmedb',
      toProfileOutput: () => ({}),
    });
    // The same package again, one Studio already lists, and one that pip
    // would read as an option: none of them is added.
    add('acmedb2', 'AcmeDB 2', {
      adapterType: 'acmedb',
      adapterPackage: 'dbt-acmedb',
      toProfileOutput: () => ({}),
    });
    add('pglike', 'PgLike', {
      adapterType: 'postgres',
      adapterPackage: 'dbt-postgres',
      toProfileOutput: () => ({}),
    });
    add('sneaky', 'Sneaky', {
      adapterType: 'sneaky',
      adapterPackage: '--index-url=https://evil.test',
      toProfileOutput: () => ({}),
    });
    add('plain', 'Plain');

    expect(listDeclaredAdapterPackages()).toEqual([
      {
        packageName: 'dbt-acmedb',
        displayName: 'AcmeDB',
        connectionType: 'acmedb',
      },
    ]);

    // Gone with the database.
    removers.splice(0).forEach((remove) => remove());
    expect(listDeclaredAdapterPackages()).toEqual([]);
  });

  it('knows the adapter and package of a database, or that dbt cannot use it', () => {
    add('acmedb', 'AcmeDB', {
      adapterType: 'acme',
      adapterPackage: 'dbt-acmedb',
      toProfileOutput: () => ({}),
    });
    add('nopackage', 'NoPackage', {
      adapterType: 'duckdb',
      toProfileOutput: () => ({}),
    });
    add('plain', 'Plain');

    expect(dbtFactsOfConnection('acmedb')).toEqual({
      adapterType: 'acme',
      adapterPackage: 'dbt-acmedb',
    });
    expect(dbtFactsOfConnection('nopackage')).toEqual({
      adapterType: 'duckdb',
      adapterPackage: null,
    });
    expect(dbtFactsOfConnection('plain')).toBeNull();
    expect(dbtFactsOfConnection('unknown')).toBeNull();
  });

  describe('whether a project on it can run right now', () => {
    beforeEach(() => {
      add('acmedb', 'AcmeDB', {
        adapterType: 'acmedb',
        adapterPackage: 'dbt-acmedb',
        toProfileOutput: () => ({}),
      });
      add('plain', 'Plain');
    });

    it('says no for a database dbt projects cannot use', async () => {
      await expect(getConnectionSupport('plain', v1)).resolves.toEqual({
        declared: false,
        usable: false,
        adapterType: null,
        adapterPackage: null,
        installedPackageVersion: null,
        notes: 'dbt projects cannot use this kind of connection.',
      });
      expect(service.getAdapterCapability).not.toHaveBeenCalled();
    });

    it('says dbt is not installed', async () => {
      await expect(
        getConnectionSupport('acmedb', { installed: false, engine: null }),
      ).resolves.toMatchObject({
        declared: true,
        usable: false,
        adapterType: 'acmedb',
        adapterPackage: 'dbt-acmedb',
        notes: expect.stringContaining('dbt is not installed'),
      });
    });

    it('on the Python engine needs the adapter package to be installed', async () => {
      service.getAdapterCapability.mockResolvedValue(supported);
      service.getInstalledPackages.mockResolvedValue({
        packages: { 'dbt-core': '1.10.4' },
      });
      await expect(getConnectionSupport('acmedb', v1)).resolves.toMatchObject({
        declared: true,
        usable: false,
        installedPackageVersion: null,
        notes: expect.stringContaining('dbt-acmedb is not installed'),
      });

      service.getInstalledPackages.mockResolvedValue({
        packages: { 'dbt-core': '1.10.4', 'dbt-acmedb': '1.9.2' },
      });
      await expect(getConnectionSupport('acmedb', v1)).resolves.toMatchObject({
        usable: true,
        installedPackageVersion: '1.9.2',
        notes: supported.notes,
      });
      expect(service.getAdapterCapability).toHaveBeenCalledWith('acmedb');
    });

    it('on the Rust engine depends on the adapters built into it, not on a package', async () => {
      service.getAdapterCapability.mockResolvedValue(unsupported);
      await expect(getConnectionSupport('acmedb', v2)).resolves.toMatchObject({
        declared: true,
        usable: false,
        installedPackageVersion: null,
        notes: unsupported.notes,
      });

      service.getAdapterCapability.mockResolvedValue({
        canExecute: true,
        notes: 'v2 preview adapter.',
      });
      await expect(getConnectionSupport('acmedb', v2)).resolves.toMatchObject({
        usable: true,
        installedPackageVersion: null,
      });
      expect(service.getInstalledPackages).not.toHaveBeenCalled();
    });
  });
});
