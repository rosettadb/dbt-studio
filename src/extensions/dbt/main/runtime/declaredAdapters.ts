import {
  findConnectorOfType,
  listConnectors,
} from '../../../../extensionApi/studioMain/connectorRegistry';
import {
  DBT_EXTENSION_ID,
  type DbtConnectionSupport,
} from '../../../../extensionApi/dbt';
import { DBT_ADAPTER_PACKAGES } from '../../shared/dbtAdapterPackages';

/** A dbt adapter package a database of an extension declared. */
export interface DeclaredAdapterPackage {
  packageName: string;
  /** The database it is for, as the user knows it. */
  displayName: string;
  connectionType: string;
}

// A PyPI project name, and nothing pip could read as an option or a URL.
const PACKAGE_NAME = /^[A-Za-z0-9]([A-Za-z0-9._-]*[A-Za-z0-9])?$/;

const supportOf = (integrations: Readonly<Record<string, unknown>>) =>
  integrations[DBT_EXTENSION_ID] as DbtConnectionSupport | undefined;

/**
 * The adapter packages the databases of extensions declared (see
 * `DbtConnectionSupport.adapterPackage`), without the ones Studio already
 * lists itself. Read every time: databases come and go with their
 * extensions.
 */
export const listDeclaredAdapterPackages = (): DeclaredAdapterPackage[] => {
  const known = new Set<string>(DBT_ADAPTER_PACKAGES);
  return listConnectors().flatMap((connector) => {
    const packageName = supportOf(connector.integrations)?.adapterPackage;
    if (
      typeof packageName !== 'string' ||
      !PACKAGE_NAME.test(packageName) ||
      known.has(packageName)
    ) {
      return [];
    }
    known.add(packageName);
    return [
      {
        packageName,
        displayName: connector.descriptor.displayName,
        connectionType: connector.type,
      },
    ];
  });
};

/**
 * What a kind of connection means for dbt: whether dbt projects can use it,
 * and with which adapter and (on the Python engine) which package.
 */
export const dbtFactsOfConnection = (
  connectionType: string,
): { adapterType: string; adapterPackage: string | null } | null => {
  const connector = findConnectorOfType(connectionType);
  // A database dbt projects can use: Studio says so in its descriptor.
  if (!connector?.descriptor.capabilities.dbt) return null;
  const declared = supportOf(connector.integrations);
  // Studio's own databases name their adapter themselves; DuckLake projects
  // run on the DuckDB adapter.
  const ownAdapterType = (connector as { dbtAdapterType?: string })
    .dbtAdapterType;
  const adapterType = declared?.adapterType ?? ownAdapterType ?? 'duckdb';
  const ownPackage = `dbt-${adapterType}`;
  let adapterPackage: string | null = null;
  if (declared) {
    adapterPackage =
      typeof declared.adapterPackage === 'string' &&
      PACKAGE_NAME.test(declared.adapterPackage)
        ? declared.adapterPackage
        : null;
  } else if ((DBT_ADAPTER_PACKAGES as readonly string[]).includes(ownPackage)) {
    adapterPackage = ownPackage;
  }
  return { adapterType, adapterPackage };
};
