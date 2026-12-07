import DuckDBBootstrap from './duckdb.service';
import type {
  PreviewResult,
  PreviewOptions,
  ColumnStat,
  FilterCondition,
} from '../../types/frontend';
import {
  buildCloudSecretQuery,
  getCloudUrl,
  isPreviewSupported,
  handleProviderError,
  convertDuckDBValue,
} from '../helpers';
import { setupExtensions } from '../helpers/extensionSetup.helper';

// ─── Format Detection ─────────────────────────────────────────────────────────

type DetectedFormat =
  | 'csv'
  | 'json'
  | 'jsonl'
  | 'parquet'
  | 'avro'
  | 'xlsx'
  | 'xls';

type PreviewMetadata = {
  detectedFormat?: DetectedFormat;
  columns?: Array<{ name: string; type: string; nullable?: boolean }>;
  totalRowsByFilter: Map<string, number>;
  columnStats?: ColumnStat[];
};

/**
 * Manual bounded cache using native Map.
 * Native Maps preserve insertion order, allowing for a simple FIFO/LRU eviction.
 */
const metadataCache = new Map<string, PreviewMetadata>();
const MAX_CACHE_SIZE = 100;

function getMetadataCacheEntry(objectPath: string): PreviewMetadata {
  const existing = metadataCache.get(objectPath);
  if (existing) {
    // Move to end of Map to mark as most recently used (LRU logic)
    metadataCache.delete(objectPath);
    metadataCache.set(objectPath, existing);
    return existing;
  }

  // Evict oldest if full
  if (metadataCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = metadataCache.keys().next().value;
    if (oldestKey !== undefined) {
      metadataCache.delete(oldestKey);
    }
  }

  const entry: PreviewMetadata = {
    totalRowsByFilter: new Map<string, number>(),
  };
  metadataCache.set(objectPath, entry);
  return entry;
}

function getFilterCacheKey(filterConditions?: FilterCondition[]): string {
  if (!filterConditions || filterConditions.length === 0) return 'no-filter';
  return JSON.stringify(
    filterConditions
      .map((c) => ({ c: c.column, o: c.operator, v: c.value }))
      .sort((a, b) => a.c.localeCompare(b.c)),
  );
}

/**
 * Compiles structured filter conditions into a safe SQL predicate.
 * Strict validation of field names, operators, and value types.
 */
function compileFilterConditions(conditions: FilterCondition[]): string {
  const valid = conditions.filter((c) => c.column && c.value !== '');
  if (valid.length === 0) return '';

  return valid
    .map((c) => {
      // 1. Validate operator
      const ALLOWED_OPERATORS = ['=', '!=', '>', '>=', '<', '<=', 'LIKE'];
      if (!ALLOWED_OPERATORS.includes(c.operator)) {
        throw new Error(`Invalid operator: ${c.operator}`);
      }

      // 2. Escape column name (double quotes for identifiers)
      const escapedCol = `"${c.column.replace(/"/g, '""')}"`;

      // 3. Escape value (single quotes for literals)
      const escapedValue = c.value.replace(/'/g, "''");

      if (c.operator === 'LIKE') {
        return `${escapedCol} LIKE '${escapedValue}'`;
      }
      return `${escapedCol} ${c.operator} '${escapedValue}'`;
    })
    .join(' AND ');
}

function detectFormatFromExtension(objectPath: string): DetectedFormat | null {
  const ext = objectPath.split('.').pop()?.toLowerCase();
  if (!ext) return null;
  if (['parquet', 'pq', 'parq'].includes(ext)) return 'parquet';
  if (ext === 'csv') return 'csv';
  if (ext === 'jsonl') return 'jsonl';
  if (ext === 'json') return 'json';
  if (ext === 'avro') return 'avro';
  if (ext === 'xlsx') return 'xlsx';
  if (ext === 'xls') return 'xls';
  return null;
}

async function detectFormatFromBytes(
  connection: any,
  objectPath: string,
): Promise<DetectedFormat | null> {
  try {
    const escaped = objectPath.replace(/'/g, "''");
    const result = await connection.run(
      `SELECT read_blob('${escaped}')[1:4] AS magic`,
    );
    const rows = await result.getRows();
    if (!rows.length) return null;
    const magic = rows[0][0];
    if (!magic) return null;
    const bytes =
      typeof magic === 'string' ? magic : Buffer.from(magic).toString('binary');
    if (bytes.startsWith('PAR1')) return 'parquet';
    if (bytes.startsWith('Obj\x01')) return 'avro'; // Avro magic bytes
    if (bytes.startsWith('{') || bytes.startsWith('[')) return 'json';
    return 'csv';
  } catch {
    return null;
  }
}

function getReaderFnForFormat(
  format: DetectedFormat,
  objectPath: string,
): string {
  const escaped = objectPath.replace(/'/g, "''");
  switch (format) {
    case 'parquet':
      return `read_parquet('${escaped}')`;
    case 'json':
    case 'jsonl':
      return `read_json_auto('${escaped}', sample_size=200)`;
    case 'avro':
      return `read_avro('${escaped}')`;
    case 'xlsx':
    case 'xls':
      return `read_excel('${escaped}')`;
    default:
      return `read_csv_auto('${escaped}', sample_size=200, auto_detect=true)`;
  }
}

// ─── Row Counting ─────────────────────────────────────────────────────────────

async function getTotalRows(
  connection: any,
  readerFn: string,
  format: DetectedFormat,
  objectPath: string,
  whereClause: string,
): Promise<number> {
  // Parquet: exact count from footer metadata when no filter is active.
  if (format === 'parquet' && !whereClause) {
    try {
      const escaped = objectPath.replace(/'/g, "''");
      const result = await connection.run(
        `SELECT SUM(num_rows) AS total FROM parquet_file_metadata('${escaped}')`,
      );
      const rows = await result.getRows();
      const total = rows[0]?.[0];
      if (total !== null && total !== undefined) {
        return Number(total);
      }
    } catch {
      // fall through to COUNT(*)
    }
  }

  // All other formats, and filtered Parquet previews: exact COUNT(*) scan.
  // DuckDB caches remote file metadata via enable_http_metadata_cache,
  // so repeated COUNT(*) calls on the same file are fast.
  const whereClauseSql = whereClause ? `WHERE ${whereClause}` : '';
  const countResult = await connection.run(
    `SELECT COUNT(*) AS cnt FROM ${readerFn} ${whereClauseSql}`,
  );
  const countRows = await countResult.getRows();
  return Number(countRows[0]?.[0] || 0);
}

// ─── Column Statistics ────────────────────────────────────────────────────────

async function computeColumnStats(
  connection: any,
  readerFn: string,
  columns: Array<{ name: string; type: string }>,
): Promise<ColumnStat[]> {
  return Promise.all(
    columns.map(async (col): Promise<ColumnStat> => {
      const escapedCol = `"${col.name.replace(/"/g, '""')}"`;
      const isNumeric = /int|float|double|decimal|numeric|real|bigint/i.test(
        col.type,
      );

      try {
        const meanExpr = isNumeric ? `AVG(${escapedCol})::VARCHAR` : `NULL`;
        const query = `
          SELECT
            COUNT(*) - COUNT(${escapedCol}) AS null_count,
            COUNT(DISTINCT ${escapedCol}) AS distinct_count,
            MIN(${escapedCol})::VARCHAR AS min_val,
            MAX(${escapedCol})::VARCHAR AS max_val,
            ${meanExpr} AS mean_val
          FROM (SELECT * FROM ${readerFn} LIMIT 10000)
        `;
        const result = await connection.run(query);
        const rows = await result.getRows();
        const row = rows[0];

        if (row) {
          const getValue = (v: any) =>
            v !== null && v !== undefined
              ? String(convertDuckDBValue(v))
              : null;
          return {
            columnName: col.name,
            columnType: col.type,
            nullCount: row[0] !== null ? Number(row[0]) : null,
            distinctCount: row[1] !== null ? Number(row[1]) : null,
            min: getValue(row[2]),
            max: getValue(row[3]),
            mean: getValue(row[4]),
            isSampleBased: true,
          };
        }
        return {
          columnName: col.name,
          columnType: col.type,
          nullCount: null,
          distinctCount: null,
          min: null,
          max: null,
          mean: null,
          isSampleBased: true,
        };
      } catch {
        return {
          columnName: col.name,
          columnType: col.type,
          nullCount: null,
          distinctCount: null,
          min: null,
          max: null,
          mean: null,
          isSampleBased: true,
        };
      }
    }),
  );
}

// ─── Schema Extraction ────────────────────────────────────────────────────────

/**
 * Formats where DESCRIBE ... LIMIT 0 fails because the reader needs to scan
 * actual rows to infer the schema. For these we use LIMIT 1 instead.
 */
const FORMATS_NEEDING_SAMPLE_FOR_SCHEMA: DetectedFormat[] = [
  'avro',
  'xlsx',
  'xls',
];

async function extractSchemaColumns(
  connection: any,
  readerFn: string,
  format?: DetectedFormat,
): Promise<Array<{ name: string; type: string; nullable?: boolean }>> {
  const limit =
    format && FORMATS_NEEDING_SAMPLE_FOR_SCHEMA.includes(format) ? 1 : 0;

  const describeResult = await connection.run(
    `DESCRIBE SELECT * FROM ${readerFn} LIMIT ${limit}`,
  );
  const describeRows = await describeResult.getRows();

  return describeRows.map((row: any) => {
    if (Array.isArray(row)) {
      return {
        name: String(row[0] ?? 'unknown'),
        type: String(row[1] ?? 'unknown'),
        nullable: row[2] !== 'NO',
      };
    }
    return {
      name: String(row.column_name ?? row.name ?? 'unknown'),
      type: String(row.column_type ?? row.type ?? 'unknown'),
      nullable: row.null !== 'NO',
    };
  });
}

// ─── Connection with timeout ──────────────────────────────────────────────────

const CONNECTION_TIMEOUT_MS = 5000;

async function getConnectionWithTimeout(): Promise<any> {
  return Promise.race([
    DuckDBBootstrap.getConnection('cloud-preview'),
    new Promise<never>((_resolve, reject) => {
      setTimeout(() => {
        reject(
          new Error(
            'Connection pool timeout: system is busy, please try again',
          ),
        );
      }, CONNECTION_TIMEOUT_MS);
    }),
  ]);
}

// ─── Secret cleanup ───────────────────────────────────────────────────────────

async function dropSecrets(connection: any): Promise<void> {
  try {
    await connection.run(`
      DROP SECRET IF EXISTS s3_secret;
      DROP SECRET IF EXISTS gcs_secret;
      DROP SECRET IF EXISTS azure_secret;
      DROP SECRET IF EXISTS minio_secret;
      DROP SECRET IF EXISTS r2_secret;
      DROP SECRET IF EXISTS b2_secret;
      DROP SECRET IF EXISTS rustfs_secret;
      DROP SECRET IF EXISTS garage_secret;
    `);
  } catch {
    // Best-effort cleanup — ignore errors
  }
}

// ─── Main Service ─────────────────────────────────────────────────────────────

const MAX_PAGE_SIZE = 1000;

// ─── Custom SQL helpers ───────────────────────────────────────────────────────

/**
 * Validates that the SQL string starts with SELECT and contains no second
 * statement. Operates on the original text so string literals containing
 * -- or semicolons cannot hide additional statements.
 *
 * Uses index-jumping instead of continue so the linter is satisfied while
 * still correctly skipping string literals and comments.
 */
function validateCustomSql(sql: string): void {
  const trimmed = sql.trim();
  if (!trimmed) throw new Error('Query is empty.');

  /**
   * Returns the index after skipping one token starting at `i`:
   *   - whitespace run
   *   - line comment  (-- ... \n)
   *   - block comment (/* ... *\/)
   * Returns -1 if nothing was skipped (i.e. i points at real content).
   */
  const skipOne = (s: string, i: number): number => {
    if (/\s/.test(s[i])) {
      let j = i + 1;
      while (j < s.length && /\s/.test(s[j])) j += 1;
      return j;
    }
    if (s[i] === '-' && s[i + 1] === '-') {
      const nl = s.indexOf('\n', i + 2);
      return nl === -1 ? s.length : nl + 1;
    }
    if (s[i] === '/' && s[i + 1] === '*') {
      const end = s.indexOf('*/', i + 2);
      return end === -1 ? s.length : end + 2;
    }
    return -1;
  };

  // Find the first real keyword by skipping leading whitespace/comments.
  let pos = 0;
  let advanced = skipOne(trimmed, pos);
  while (advanced !== -1) {
    pos = advanced;
    advanced = skipOne(trimmed, pos);
  }

  if (trimmed.slice(pos, pos + 6).toUpperCase() !== 'SELECT') {
    throw new Error(
      'Only SELECT statements are allowed in the SQL query panel.',
    );
  }

  // Scan the full text for a second statement, skipping literals/comments.
  pos = 0;
  while (pos < trimmed.length) {
    const ch = trimmed[pos];

    // Single-quoted string literal — advance past it, handling '' escapes.
    if (ch === "'") {
      pos += 1;
      while (pos < trimmed.length) {
        if (trimmed[pos] === "'" && trimmed[pos + 1] === "'") {
          pos += 2;
        } else if (trimmed[pos] === "'") {
          pos += 1;
          break;
        } else {
          pos += 1;
        }
      }
    } else if (ch === '"') {
      // Double-quoted identifier — advance past it, handling "" escapes.
      pos += 1;
      while (pos < trimmed.length) {
        if (trimmed[pos] === '"' && trimmed[pos + 1] === '"') {
          pos += 2;
        } else if (trimmed[pos] === '"') {
          pos += 1;
          break;
        } else {
          pos += 1;
        }
      }
    } else if (ch === '$') {
      // Dollar-quoted literal: $$...$$ or $tag$...$tag$.
      // A tag contains only letters, digits, and underscores (DuckDB rule).
      // If the character after the opening $ is not a letter/digit/underscore
      // or another $, this is not a dollar-quote — advance one character.
      const tagMatch = /^\$([A-Za-z0-9_]*)\$/.exec(trimmed.slice(pos));
      if (tagMatch) {
        const openTag = tagMatch[0]; // e.g. "$$" or "$body$"
        const closeTag = openTag; // closing tag is identical
        const bodyStart = pos + openTag.length;
        const closeIdx = trimmed.indexOf(closeTag, bodyStart);
        // If no closing tag is found, treat the rest as consumed (DuckDB
        // would also reject it, but we don't want a false semicolon hit).
        pos = closeIdx === -1 ? trimmed.length : closeIdx + closeTag.length;
      } else {
        pos += 1;
      }
    } else if (ch === '-' && trimmed[pos + 1] === '-') {
      // Line comment
      const nl = trimmed.indexOf('\n', pos + 2);
      pos = nl === -1 ? trimmed.length : nl + 1;
    } else if (ch === '/' && trimmed[pos + 1] === '*') {
      // Block comment
      const end = trimmed.indexOf('*/', pos + 2);
      pos = end === -1 ? trimmed.length : end + 2;
    } else if (ch === ';') {
      // Advance past the semicolon and skip any trailing whitespace/comments.
      // If only whitespace and/or comments remain, this is still one statement.
      let rest = pos + 1;
      let advanced2 = skipOne(trimmed, rest);
      while (advanced2 !== -1) {
        rest = advanced2;
        advanced2 = skipOne(trimmed, rest);
      }
      if (rest < trimmed.length) {
        throw new Error('Only a single statement is allowed.');
      }
      pos = trimmed.length; // nothing left to scan
    } else {
      pos += 1;
    }
  }
}

/**
 * Wraps the user query in a CTE so `tbl` resolves to the reader function
 * without touching string literals or column aliases.
 *
 * Input:  SELECT 'tbl' AS label, col FROM tbl LIMIT 10
 * Output: WITH tbl AS (SELECT * FROM read_parquet('s3://...'))
 *         SELECT 'tbl' AS label, col FROM tbl LIMIT 10
 */
function rewriteCustomSql(sql: string, readerFn: string): string {
  const body = sql.trimEnd().replace(/;$/, '');
  return `WITH tbl AS (SELECT * FROM ${readerFn})\n${body}`;
}

class CloudPreviewService {
  static async previewCloudData({
    provider,
    cloudConfig,
    objectPath,
    previewType = 'sample',
    limit,
    page = 0,
    pageSize = 25,
    filterConditions = [],
    knownTotalRows,
    customSql,
  }: PreviewOptions): Promise<PreviewResult> {
    // Validate and cap pagination
    const parsedPage = Math.max(0, Math.floor(page));
    const parsedPageSize = Math.max(
      1,
      Math.min(Math.floor(pageSize), MAX_PAGE_SIZE),
    );
    const effectivePageSize =
      limit !== undefined
        ? Math.min(Math.floor(limit), MAX_PAGE_SIZE)
        : parsedPageSize;

    const startTime = Date.now();
    const metadata = getMetadataCacheEntry(objectPath);

    // Prefer filterConditions over raw whereClause
    const activeFilterConditions =
      filterConditions.length > 0 ? filterConditions : [];
    const filterCacheKey = getFilterCacheKey(activeFilterConditions);
    const sanitizedWhereClause = compileFilterConditions(
      activeFilterConditions,
    );

    let connection: any = null;
    try {
      connection = await getConnectionWithTimeout();

      // Enable DuckDB's built-in HTTP metadata and object caching.
      // DuckDB handles remote file caching natively — no application-level
      // cache is needed on top of this.
      await connection.run('SET enable_http_metadata_cache = true');
      await connection.run('SET enable_object_cache = true');

      // Install and load required extensions (idempotent)
      await setupExtensions(connection, provider, objectPath);

      // Configure cloud access secrets
      const secretQuery = await buildCloudSecretQuery(provider, cloudConfig);
      await connection.run(secretQuery);

      // Detect format once per object — extension first, then magic bytes.
      const { detectedFormat: cachedDetectedFormat } = metadata;
      let detectedFormat = cachedDetectedFormat;
      if (!detectedFormat) {
        detectedFormat = detectFormatFromExtension(objectPath) ?? undefined;
        if (!detectedFormat) {
          detectedFormat =
            (await detectFormatFromBytes(connection, objectPath)) ?? undefined;
        }
        if (detectedFormat) {
          metadata.detectedFormat = detectedFormat;
        }
      }
      if (!detectedFormat) {
        return {
          success: false,
          error:
            'Unsupported or undetectable file format. Supported: parquet, csv, json, jsonl, avro, xlsx, xls.',
          objectPath,
          previewType,
        };
      }

      // Build reader function
      const readerFn = getReaderFnForFormat(detectedFormat, objectPath);

      let data: any[] = [];
      let columns: Array<{ name: string; type: string; nullable?: boolean }> =
        [];
      let columnStats: ColumnStat[] | undefined;

      if (previewType === 'schema') {
        columns =
          metadata.columns ??
          (await extractSchemaColumns(connection, readerFn, detectedFormat));
        metadata.columns = columns;
        return {
          success: true,
          data: [],
          columns,
          totalRows: 0,
          objectPath,
          previewType,
          detectedFormat,
          executionTimeMs: Date.now() - startTime,
        };
      }

      if (previewType === 'stats') {
        columns =
          metadata.columns ??
          (await extractSchemaColumns(connection, readerFn, detectedFormat));
        metadata.columns = columns;
        columnStats =
          metadata.columnStats ??
          (await computeColumnStats(connection, readerFn, columns));
        metadata.columnStats = columnStats;
        return {
          success: true,
          data: columnStats as any,
          columns,
          totalRows: 0,
          objectPath,
          previewType,
          detectedFormat,
          executionTimeMs: Date.now() - startTime,
        };
      }

      if (previewType === 'custom-sql') {
        if (!customSql) {
          return {
            success: false,
            error: 'No SQL query provided.',
            objectPath,
            previewType,
          };
        }
        validateCustomSql(customSql);
        const rewrittenSql = rewriteCustomSql(customSql, readerFn);
        // Strip trailing semicolon, then wrap in a row cap.
        // The inner query ends with \n so a trailing line comment (-- ...)
        // doesn't swallow the generated closing parenthesis, alias, or LIMIT.
        // Fetch MAX_PAGE_SIZE + 1 rows so we can detect truncation without
        // returning the extra row to the caller.
        const innerSql = rewrittenSql.trimEnd().replace(/;$/, '');
        const finalSql = `SELECT * FROM (\n${innerSql}\n) AS _custom_sql_result LIMIT ${MAX_PAGE_SIZE + 1}`;

        // Extract column names via DESCRIBE before running the query so we
        // always get real names even when result.schema is not populated.
        try {
          const describeResult = await connection.run(`DESCRIBE ${finalSql}`);
          const describeRows = await describeResult.getRows();
          columns = describeRows.map((row: any) => {
            if (Array.isArray(row)) {
              return {
                name: String(row[0] ?? 'unknown'),
                type: String(row[1] ?? 'unknown'),
              };
            }
            return {
              name: String(row.column_name ?? row.name ?? 'unknown'),
              type: String(row.column_type ?? row.type ?? 'unknown'),
            };
          });
        } catch {
          // DESCRIBE failed — fall back to running the query and reading schema from it
        }

        const result = await connection.run(finalSql);
        const allRows = await result.getRows();
        // Detect truncation: if we got MAX_PAGE_SIZE + 1 rows the real result
        // is larger than the cap. Drop the sentinel row before returning.
        const isTruncated = allRows.length > MAX_PAGE_SIZE;
        const rows = isTruncated ? allRows.slice(0, MAX_PAGE_SIZE) : allRows;

        // If DESCRIBE didn't give us columns, try result.schema then row keys
        if (columns.length === 0) {
          if (result.schema?.fields) {
            columns = result.schema.fields.map((field: any) => ({
              name: field.name,
              type: field.type?.toString() || 'unknown',
            }));
          } else if (rows.length > 0) {
            const firstRow = rows[0];
            if (Array.isArray(firstRow)) {
              columns = firstRow.map((_: any, i: number) => ({
                name: `Column ${i + 1}`,
                type: 'unknown',
              }));
            } else if (typeof firstRow === 'object' && firstRow !== null) {
              columns = Object.keys(firstRow).map((key) => ({
                name: key,
                type: 'unknown',
              }));
            }
          }
        }

        data = rows.map((row: any) => {
          if (Array.isArray(row))
            return row.map((cell: any) => convertDuckDBValue(cell));
          if (typeof row === 'object' && row !== null) {
            const convertedRow: any = {};
            Object.keys(row).forEach((key) => {
              convertedRow[key] = convertDuckDBValue(row[key]);
            });
            return convertedRow;
          }
          return convertDuckDBValue(row);
        });

        return {
          success: true,
          data,
          columns,
          totalRows: rows.length,
          isTruncated,
          page: 0,
          pageSize: rows.length,
          objectPath,
          previewType,
          detectedFormat,
          executionTimeMs: Date.now() - startTime,
        };
      }

      // Paginated sample query
      const offset = parsedPage * effectivePageSize;
      const whereClauseSql = sanitizedWhereClause
        ? `WHERE ${sanitizedWhereClause}`
        : '';
      const query = `SELECT * FROM ${readerFn} ${whereClauseSql} LIMIT ${effectivePageSize} OFFSET ${offset}`;

      const result = await connection.run(query);
      const rows = await result.getRows();

      // Extract columns from result schema
      if (result.schema?.fields) {
        columns = result.schema.fields.map((field: any) => ({
          name: field.name,
          type: field.type?.toString() || 'unknown',
        }));
        metadata.columns = columns;
      } else {
        try {
          columns =
            metadata.columns ??
            (await extractSchemaColumns(connection, readerFn, detectedFormat));
          metadata.columns = columns;
        } catch {
          if (rows.length > 0) {
            const firstRow = rows[0];
            if (Array.isArray(firstRow)) {
              columns = firstRow.map((_: any, i: number) => ({
                name: `Column ${i + 1}`,
                type: 'unknown',
              }));
            } else if (typeof firstRow === 'object' && firstRow !== null) {
              columns = Object.keys(firstRow).map((key) => ({
                name: key,
                type: 'unknown',
              }));
            }
          }
        }
      }

      let totalRows =
        parsedPage > 0 && Number.isFinite(knownTotalRows)
          ? knownTotalRows
          : undefined;
      if (totalRows === undefined) {
        totalRows = metadata.totalRowsByFilter.get(filterCacheKey);
      }
      if (totalRows === undefined) {
        totalRows = await getTotalRows(
          connection,
          readerFn,
          detectedFormat,
          objectPath,
          sanitizedWhereClause,
        );
        metadata.totalRowsByFilter.set(filterCacheKey, totalRows);
      }
      const isEstimatedCount = false;

      // Convert DuckDB-specific types
      data = rows.map((row: any) => {
        if (Array.isArray(row)) {
          return row.map((cell: any) => convertDuckDBValue(cell));
        }
        if (typeof row === 'object' && row !== null) {
          const convertedRow: any = {};
          Object.keys(row).forEach((key) => {
            convertedRow[key] = convertDuckDBValue(row[key]);
          });
          return convertedRow;
        }
        return convertDuckDBValue(row);
      });

      return {
        success: true,
        data,
        columns,
        totalRows,
        isEstimatedCount,
        page: parsedPage,
        pageSize: effectivePageSize,
        objectPath,
        previewType,
        detectedFormat,
        activeWhereClause: sanitizedWhereClause || undefined,
        executionTimeMs: Date.now() - startTime,
      };
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Error in previewCloudData:', error);

      const errorMessage =
        error instanceof Error ? error.message : String(error);

      return handleProviderError(
        provider,
        errorMessage,
        objectPath,
        previewType,
      );
    } finally {
      if (connection) {
        await dropSecrets(connection);
        await DuckDBBootstrap.releaseConnection(connection);
      }
    }
  }

  static getCloudUrl = getCloudUrl;

  static isPreviewSupported = isPreviewSupported;
}

export default CloudPreviewService;
