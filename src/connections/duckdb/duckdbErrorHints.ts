import { storageNumberLabel } from '../../shared/duckdbVersion';
import { getDuckDbEngineVersion } from '../../main/utils/duckdbEngineVersion';

/**
 * Plain-language hints for DuckDB 2.0 errors. The hint is shown next to
 * DuckDB's own message, never instead of it. Error texts were collected from
 * DuckDB 2.0.1 (plan 97, Phase 0).
 */

const REMOVED_SETTINGS: Record<string, string> = {
  enable_http_logging: "Use CALL enable_logging('HTTP') instead.",
  http_logging_output: "Use CALL enable_logging('HTTP') instead.",
  custom_profiling_settings: 'Use the tracked_metrics setting instead.',
};

const SETTINGS_TOGGLE =
  'Turn on "DuckDB 1.x SQL compatibility" in Settings → DuckDB';

export function hintForDuckDbError(
  message: string | undefined | null,
): string | undefined {
  if (!message) return undefined;

  const storage =
    /Trying to read a database file with version number (\d+)/.exec(message);
  if (storage) {
    const made = storageNumberLabel(Number(storage[1]));
    return `This file was made by ${made}, which is newer than the DuckDB ${getDuckDbEngineVersion()} in Studio. Open it with that DuckDB version, or update Studio.`;
  }

  if (
    /Failed to download extension/.test(message) &&
    /Could not establish connection|HTTP/.test(message)
  ) {
    return `DuckDB ${getDuckDbEngineVersion()} downloads its extensions once, the first time each one is used. Connect to the internet and try again.`;
  }

  if (message.includes('S3 URL parameters are disabled')) {
    return 'DuckDB 2.0 no longer accepts S3 keys in the URL. Create a secret (CREATE SECRET) or add the bucket in Cloud Explorer.';
  }

  const removed = /unrecognized configuration parameter "([a-z_]+)"/.exec(
    message,
  );
  if (removed && REMOVED_SETTINGS[removed[1]]) {
    return `The ${removed[1]} setting was removed in DuckDB 2.0. ${REMOVED_SETTINGS[removed[1]]}`;
  }

  if (message.includes('Deprecated lambda arrow (->)')) {
    return `DuckDB 2.0 writes lambdas as lambda x: x + 1. ${SETTINGS_TOGGLE} to keep x -> x + 1.`;
  }

  if (message.includes('Current transaction is aborted')) {
    return `An earlier statement in this transaction failed. Run ROLLBACK, then try again. ${SETTINGS_TOGGLE} to keep 1.x transaction behaviour.`;
  }

  if (/Division by zero in expression/.test(message)) {
    return `Integer division (//) and modulo (%) by zero now raise an error. Wrap the expression in TRY(…), or ${SETTINGS_TOGGLE.charAt(0).toLowerCase()}${SETTINGS_TOGGLE.slice(1)} to get NULL.`;
  }

  return undefined;
}

/** DuckDB's message, followed by the hint when there is one. */
export function withDuckDbHint(message: string): string {
  const hint = hintForDuckDbError(message);
  return hint ? `${message}\n\nHint: ${hint}` : message;
}
