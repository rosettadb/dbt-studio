/**
 * SqlQueryPanel — SQL editor + results for the Object Explorer Query tab.
 *
 * The user writes a SELECT against `tbl`, clicks Run (or presses Ctrl/Cmd+Enter),
 * and sees the results in a table below. `tbl` is a placeholder that the backend
 * rewrites to the DuckDB reader function for the actual file.
 *
 * State (sql text, results, loading, error) is local to this panel; it does
 * not need to be shared with InlineDataPreview's pagination or filter state.
 */

import React, { useState, useCallback, useRef } from 'react';
import {
  Box,
  Button,
  Typography,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Alert,
  CircularProgress,
  Chip,
  Tooltip,
} from '@mui/material';
import { PlayArrow, Stop } from '@mui/icons-material';
import type {
  PreviewResult,
  CloudProvider,
  CloudStorageConfig,
} from '../../../types/frontend';
import { usePreviewData } from '../../controllers/cloudExplorer.controller';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const sanitizeText = (text: string): string => {
  if (typeof text !== 'string') return String(text);
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u200b-\u200f\u2060-\u206f]/g, '')
    .replace(/[\u2000-\u200a]/g, ' ')
    .replace(/[^\u0020-\u007e]/g, (char) => {
      const code = char.charCodeAt(0);
      if (code >= 0x80 && code <= 0x024f) return char;
      if (code >= 0x1e00 && code <= 0x1eff) return char;
      return '?';
    })
    .trim();
};

const PLACEHOLDER_QUERY = 'SELECT *\nFROM tbl\nLIMIT 100';

// ─── Props ────────────────────────────────────────────────────────────────────

interface SqlQueryPanelProps {
  provider: CloudProvider;
  config: CloudStorageConfig;
  bucketName: string;
  objectName: string;
  hasServerContext: boolean;
}

// ─── Component ────────────────────────────────────────────────────────────────

export const SqlQueryPanel: React.FC<SqlQueryPanelProps> = ({
  provider,
  config,
  bucketName,
  objectName,
  hasServerContext,
}) => {
  const [sql, setSql] = useState(PLACEHOLDER_QUERY);
  const [queryResult, setQueryResult] = useState<PreviewResult | null>(null);
  const [queryError, setQueryError] = useState<string | undefined>(undefined);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // Incremented on every Run and on Stop. Each run captures its own id at
  // start; it ignores the result if the id has changed by the time it resolves.
  const runIdRef = useRef(0);

  const previewMutation = usePreviewData();
  const isRunning = previewMutation.isLoading;

  const handleRun = useCallback(async () => {
    if (!hasServerContext || !sql.trim()) return;
    runIdRef.current += 1;
    const thisRunId = runIdRef.current;
    setQueryError(undefined);
    setQueryResult(null);
    try {
      const result = await previewMutation.mutateAsync({
        provider,
        config,
        bucketName,
        objectName,
        previewType: 'custom-sql',
        customSql: sql,
      });
      if (runIdRef.current !== thisRunId) return;
      if (result.success) {
        setQueryResult(result);
      } else {
        setQueryError(result.error || 'Query failed.');
      }
    } catch (err) {
      if (runIdRef.current !== thisRunId) return;
      setQueryError(err instanceof Error ? err.message : String(err));
    }
  }, [
    hasServerContext,
    sql,
    previewMutation,
    provider,
    config,
    bucketName,
    objectName,
  ]);

  const handleStop = useCallback(() => {
    runIdRef.current += 1; // invalidate any in-flight run
    previewMutation.reset();
  }, [previewMutation]);

  // Ctrl/Cmd+Enter to run
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      handleRun();
    }
  };

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        gap: 1.5,
      }}
    >
      {/* Editor */}
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography variant="caption" color="text.secondary" sx={{ flex: 1 }}>
            Use <code>tbl</code> to refer to the file. Only SELECT queries are
            allowed.
          </Typography>
          {isRunning ? (
            <Tooltip title="Cancel query">
              <Button
                variant="outlined"
                size="small"
                color="error"
                startIcon={<Stop />}
                onClick={handleStop}
              >
                Stop
              </Button>
            </Tooltip>
          ) : (
            <Tooltip title="Run query (Ctrl+Enter / ⌘+Enter)">
              <span>
                <Button
                  variant="contained"
                  size="small"
                  startIcon={<PlayArrow />}
                  onClick={handleRun}
                  disabled={!hasServerContext || !sql.trim()}
                >
                  Run
                </Button>
              </span>
            </Tooltip>
          )}
        </Box>

        <Box
          component="textarea"
          ref={textareaRef}
          value={sql}
          onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
            setSql(e.target.value)
          }
          onKeyDown={handleKeyDown}
          spellCheck={false}
          sx={{
            width: '100%',
            minHeight: 110,
            maxHeight: 220,
            resize: 'vertical',
            fontFamily: 'monospace',
            fontSize: '0.85rem',
            p: 1.5,
            border: '1px solid',
            borderColor: 'divider',
            borderRadius: 1,
            backgroundColor: 'action.hover',
            color: 'text.primary',
            outline: 'none',
            boxSizing: 'border-box',
            '&:focus': {
              borderColor: 'primary.main',
            },
          }}
        />
      </Box>

      {/* Loading state */}
      {isRunning && (
        <Box
          sx={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 2,
          }}
        >
          <CircularProgress size={20} />
          <Typography variant="body2" color="text.secondary">
            Running query…
          </Typography>
        </Box>
      )}

      {/* Results */}
      {!isRunning && queryError && (
        <Alert severity="error" sx={{ flexShrink: 0 }}>
          {queryError}
        </Alert>
      )}

      {!isRunning && queryResult && queryResult.data && queryResult.columns && (
        <Box
          sx={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
          }}
        >
          <Box sx={{ mb: 0.5, display: 'flex', alignItems: 'center', gap: 1 }}>
            <Chip
              label={`${queryResult.data.length.toLocaleString()} row${queryResult.data.length !== 1 ? 's' : ''}`}
              size="small"
              color="success"
              variant="outlined"
            />
            {queryResult.executionTimeMs !== undefined && (
              <Typography variant="caption" color="text.secondary">
                {queryResult.executionTimeMs} ms
              </Typography>
            )}
          </Box>

          {queryResult.data.length === 0 ? (
            <Typography color="text.secondary" variant="body2">
              Query returned no rows.
            </Typography>
          ) : (
            <TableContainer
              component={Paper}
              sx={{
                flex: 1,
                overflow: 'auto',
                maxHeight: 420,
                maxWidth: '100%',
              }}
            >
              <Table stickyHeader size="small" sx={{ minWidth: 'max-content' }}>
                <TableHead>
                  <TableRow>
                    {queryResult.columns.map((col) => (
                      <TableCell
                        key={col.name}
                        sx={{
                          fontWeight: 'bold',
                          minWidth: 120,
                          whiteSpace: 'nowrap',
                          py: 1,
                        }}
                      >
                        <Box>
                          <Typography variant="body2">{col.name}</Typography>
                          <Typography variant="caption" color="text.secondary">
                            {col.type}
                          </Typography>
                        </Box>
                      </TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {queryResult.data.map((row, rowIdx) => (
                    // eslint-disable-next-line react/no-array-index-key
                    <TableRow
                      key={rowIdx}
                      hover
                      sx={{ '& .MuiTableCell-root': { py: 0.5 } }}
                    >
                      {queryResult.columns!.map((col, colIdx) => {
                        const cellValue = Array.isArray(row)
                          ? row[colIdx]
                          : row[col.name];
                        const displayValue =
                          cellValue !== null && cellValue !== undefined
                            ? sanitizeText(String(cellValue))
                            : '—';
                        return (
                          <TableCell
                            key={col.name}
                            sx={{ minWidth: 120, py: 0.5 }}
                          >
                            <Typography
                              variant="body2"
                              sx={{
                                maxWidth: 200,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                fontFamily: 'monospace',
                              }}
                              title={displayValue}
                            >
                              {displayValue}
                            </Typography>
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Box>
      )}

      {!queryResult && !queryError && !isRunning && (
        <Box
          sx={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            border: '1px dashed',
            borderColor: 'divider',
            borderRadius: 1,
            p: 3,
          }}
        >
          <Typography color="text.secondary" variant="body2">
            Write a SELECT query above and click Run to see results here.
          </Typography>
        </Box>
      )}
    </Box>
  );
};
