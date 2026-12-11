/**
 * Makes the rows of a query plain JSON: a database driver hands out BigInt
 * and Date values, which neither the page components nor the agent can take.
 */
export function normalizeAnalyticsValue(value: unknown): unknown {
  if (typeof value === 'bigint') {
    return value <= BigInt(Number.MAX_SAFE_INTEGER) &&
      value >= BigInt(Number.MIN_SAFE_INTEGER)
      ? Number(value)
      : value.toString();
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (Array.isArray(value)) {
    return value.map((item) => normalizeAnalyticsValue(item));
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, val]) => [
        key,
        normalizeAnalyticsValue(val),
      ]),
    );
  }

  return value;
}

export function normalizeAnalyticsRows(rows: any[]): any[] {
  return rows.map((row) => normalizeAnalyticsValue(row) as any);
}
