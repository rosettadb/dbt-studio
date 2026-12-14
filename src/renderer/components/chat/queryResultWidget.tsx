import React from 'react';
import {
  Box,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import type { ChatToolWidgetProps } from './contributions/types';

/** The rows of a query as the SQL tools report them to the assistant. */
export interface QueryResultTable {
  columns: string[];
  /** A row the tool cut short is kept as its text. */
  rows: Array<Record<string, unknown> | string>;
  totalRowCount: number;
}

const HEADER = /^Query Results \((\d+) rows total, showing first \d+\):$/;
const ROW = /^Row \d+: (.*)$/;

/**
 * Reads the result text of the SQL tools ("Query Results (N rows total,
 * showing first M):", a "Columns:" line, one "Row i: {json}" line per row)
 * back into a table. Null for anything else: an error, a command, no rows.
 */
export const parseQueryResultText = (
  text: unknown,
): QueryResultTable | null => {
  if (typeof text !== 'string') return null;
  const lines = text.split('\n');
  const header = HEADER.exec(lines[0] ?? '');
  if (!header) return null;

  const rows = lines.flatMap(
    (line): Array<Record<string, unknown> | string> => {
      const match = ROW.exec(line);
      if (!match) return [];
      try {
        const value = JSON.parse(match[1]);
        return value && typeof value === 'object' && !Array.isArray(value)
          ? [value as Record<string, unknown>]
          : [match[1]];
      } catch {
        return [match[1]];
      }
    },
  );
  if (rows.length === 0) return null;

  // The names as the rows carry them: the "Columns:" line cannot tell a
  // comma inside a name from the one between two names.
  const firstRow = rows.find(
    (row): row is Record<string, unknown> => typeof row !== 'string',
  );
  const columnsLine = lines.find((line) => line.startsWith('Columns: '));
  const columns = firstRow
    ? Object.keys(firstRow)
    : (columnsLine?.slice('Columns: '.length).split(', ') ?? []);
  if (columns.length === 0) return null;

  return { columns, rows, totalRowCount: Number(header[1]) };
};

/** The most rows of a statement the chat ran for the user that it shows. */
export const CHAT_RUN_MAX_ROWS = 200;

/**
 * What a connection answered a statement with, as a table. Null when it
 * has no rows to show: a command, an empty result, an error.
 */
export const tableOfQueryResponse = (response: {
  data?: unknown;
  fields?: Array<{ name: string }>;
  rowCount?: number;
}): QueryResultTable | null => {
  const data = Array.isArray(response.data) ? response.data : [];
  if (data.length === 0) return null;
  const first = data[0];
  const columns =
    response.fields?.map((field) => field.name) ??
    (first && typeof first === 'object' ? Object.keys(first) : []);
  if (columns.length === 0) return null;
  return {
    columns,
    rows: data.slice(0, CHAT_RUN_MAX_ROWS) as Array<Record<string, unknown>>,
    totalRowCount: Math.max(response.rowCount ?? 0, data.length),
  };
};

const cellText = (value: unknown): string => {
  if (typeof value === 'string') return value;
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
};

const cellSx = {
  fontSize: '0.72rem',
  py: 0.25,
  px: 1,
  maxWidth: 260,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
} as const;

/**
 * A result as a table: the rows, and how many there are under them.
 * `maxHeight` is how tall the rows get before they scroll (280 under a
 * call; `none` where the table has the room, as in the side panel).
 */
export const QueryResultTableView: React.FC<{
  table: QueryResultTable;
  maxHeight?: number | string;
}> = ({ table, maxHeight = 280 }) => {
  const { columns, rows, totalRowCount } = table;

  return (
    <Box
      sx={{
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 1,
        overflow: 'hidden',
      }}
    >
      <TableContainer sx={{ maxHeight }}>
        <Table size="small" stickyHeader aria-label="Query result">
          <TableHead>
            <TableRow>
              {columns.map((column) => (
                <TableCell key={column} sx={{ ...cellSx, fontWeight: 600 }}>
                  {column}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((row, index) => (
              // The rows of one result never change order.
              // eslint-disable-next-line react/no-array-index-key
              <TableRow key={index} hover>
                {typeof row === 'string' ? (
                  <TableCell
                    colSpan={columns.length}
                    sx={{
                      ...cellSx,
                      maxWidth: 'none',
                      fontFamily: 'monospace',
                    }}
                  >
                    {row}
                  </TableCell>
                ) : (
                  columns.map((column) => (
                    <TableCell
                      key={column}
                      title={
                        row[column] == null ? undefined : cellText(row[column])
                      }
                      sx={{
                        ...cellSx,
                        color:
                          row[column] == null ? 'text.disabled' : undefined,
                      }}
                    >
                      {row[column] == null ? 'NULL' : cellText(row[column])}
                    </TableCell>
                  ))
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <Typography
        variant="caption"
        sx={{
          display: 'block',
          px: 1,
          py: 0.25,
          color: 'text.secondary',
          borderTop: '1px solid',
          borderColor: 'divider',
          fontSize: '0.68rem',
        }}
      >
        {rows.length < totalRowCount
          ? `First ${rows.length} of ${totalRowCount} rows`
          : `${totalRowCount} ${totalRowCount === 1 ? 'row' : 'rows'}`}
      </Typography>
    </Box>
  );
};

/**
 * The rows a SQL tool came back with, as a table under the call. The
 * full-window chat has no result pane, so the conversation shows them.
 */
export const QueryResultWidget: React.FC<ChatToolWidgetProps> = ({ call }) => {
  const table = React.useMemo(
    () => parseQueryResultText((call.result as { output?: unknown })?.output),
    [call.result],
  );
  if (!table) return null;
  return <QueryResultTableView table={table} />;
};
