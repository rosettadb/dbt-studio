import type { DbtConnectionSupportStatus } from '../../../../extensionApi/dbt';
import { DbtCoreVersionService } from './dbtCoreVersion.service';
import { dbtFactsOfConnection } from './declaredAdapters';

/**
 * What a kind of connection means for dbt with the installed dbt: whether
 * dbt projects can use it, and whether a project on it can run right now.
 */
export const getConnectionSupport = async (
  connectionType: string,
  runtime: { installed: boolean; engine: 'v1' | 'v2' | null },
): Promise<DbtConnectionSupportStatus> => {
  const facts = dbtFactsOfConnection(connectionType);
  if (!facts) {
    return {
      declared: false,
      usable: false,
      adapterType: null,
      adapterPackage: null,
      installedPackageVersion: null,
      notes: 'dbt projects cannot use this kind of connection.',
    };
  }
  const base = {
    declared: true,
    adapterType: facts.adapterType,
    adapterPackage: facts.adapterPackage,
  };
  if (!runtime.installed) {
    return {
      ...base,
      usable: false,
      installedPackageVersion: null,
      notes: 'dbt is not installed. Install it in Settings → dbt™ Core.',
    };
  }

  const capability = await DbtCoreVersionService.getAdapterCapability(
    facts.adapterType,
  );
  if (runtime.engine === 'v2' || !capability.canExecute) {
    // The Rust engine: its adapters are built in, there is no package.
    return {
      ...base,
      usable: capability.canExecute,
      installedPackageVersion: null,
      notes: capability.notes,
    };
  }

  if (!facts.adapterPackage) {
    return {
      ...base,
      usable: true,
      installedPackageVersion: null,
      notes: capability.notes,
    };
  }
  const { packages } = await DbtCoreVersionService.getInstalledPackages();
  const installedPackageVersion = packages[facts.adapterPackage] ?? null;
  return {
    ...base,
    usable: installedPackageVersion !== null,
    installedPackageVersion,
    notes: installedPackageVersion
      ? capability.notes
      : `The dbt adapter package ${facts.adapterPackage} is not installed. Install it in Settings → dbt™ Core.`,
  };
};
