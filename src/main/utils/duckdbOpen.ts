import path from 'path';
import { DuckDBInstance } from '@duckdb/node-api';
import {
  LEGACY_SQL_COMPAT_SETTINGS,
  STUDIO_STORAGE_COMPAT_VERSION,
} from '../../shared/duckdbVersion';
import { hintForDuckDbError } from '../../connections/duckdb/duckdbErrorHints';

/**
 * The one way Studio opens DuckDB. Every instance gets the same rules:
 *
 * - `storage_compatibility_version`: files DuckDB creates can be read by
 *   DuckDB 1.4+. It has no effect on existing files, which keep their own
 *   storage version.
 * - The 1.x SQL compatibility settings, while the Settings switch is on
 *   (`duckdbLegacySqlCompat`, default on).
 * - Open errors turned into plain messages.
 */

export type OpenDuckDBOptions = {
  readOnly?: boolean;
  /** Extra instance config (memory_limit, threads, …). */
  config?: Record<string, string>;
  /** Skips the settings lookup; used by tests and callers that know it. */
  legacySqlCompat?: boolean;
};

/** Reads the Settings switch. Missing or unreadable settings mean "on". */
export async function isLegacySqlCompatEnabled(): Promise<boolean> {
  try {
    const { default: databaseStore } = await import('../database');
    const settings = await databaseStore.getField('settings');
    return settings?.duckdbLegacySqlCompat !== false;
  } catch {
    return true;
  }
}

export function buildDuckDBConfig(
  options: OpenDuckDBOptions & { legacySqlCompat: boolean },
): Record<string, string> {
  return {
    ...(options.legacySqlCompat ? LEGACY_SQL_COMPAT_SETTINGS : {}),
    ...options.config,
    storage_compatibility_version: STUDIO_STORAGE_COMPAT_VERSION,
    ...(options.readOnly ? { access_mode: 'READ_ONLY' } : {}),
  };
}

/**
 * Plain message for an error thrown while opening a database file, or
 * undefined to keep DuckDB's own message.
 */
export function describeDuckDBOpenError(
  filePath: string,
  message: string,
): string | undefined {
  const fileName = path.basename(filePath);
  if (message.includes('not a valid DuckDB database file')) {
    return `${fileName} is not a DuckDB database.`;
  }
  if (message.includes('Conflicting lock')) {
    const pid = /PID (\d+)/.exec(message)?.[1];
    return `${fileName} is locked by another process${pid ? ` (PID ${pid})` : ''}. Close any DuckDB CLI sessions and try again.`;
  }
  const hint = hintForDuckDbError(message);
  if (hint) {
    return `${fileName} can't be opened. ${hint}`;
  }
  return undefined;
}

export class DuckDBOpenError extends Error {
  readonly originalMessage: string;

  constructor(message: string, originalMessage: string) {
    super(message);
    this.name = 'DuckDBOpenError';
    this.originalMessage = originalMessage;
  }
}

export async function openDuckDB(
  filePath: string,
  options: OpenDuckDBOptions = {},
): Promise<DuckDBInstance> {
  const legacySqlCompat =
    options.legacySqlCompat ?? (await isLegacySqlCompatEnabled());
  const config = buildDuckDBConfig({ ...options, legacySqlCompat });
  try {
    return await DuckDBInstance.create(filePath, config);
  } catch (error: any) {
    const original = error?.message ?? String(error);
    const plain =
      filePath === ':memory:'
        ? undefined
        : describeDuckDBOpenError(filePath, original);
    if (plain) {
      throw new DuckDBOpenError(plain, original);
    }
    throw error;
  }
}
