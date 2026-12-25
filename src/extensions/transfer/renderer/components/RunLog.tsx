import React from 'react';
import { Box, IconButton, Tooltip, Typography } from '@mui/material';
import ContentCopy from '@mui/icons-material/ContentCopy';
import ExpandLess from '@mui/icons-material/ExpandLess';
import ExpandMore from '@mui/icons-material/ExpandMore';
import { toast } from 'react-toastify';
import { copyText } from '../../../../extensionApi/studio/clipboard';
import { getRunLog } from '../transfer.service';
import { transferStore, useTransferState } from '../transferStore';

const NO_LINES: string[] = [];

/**
 * What the Rosetta CLI printed for a run. The lines of a run that goes on
 * arrive as they are printed; the log of an earlier run is read from disk
 * when it is first shown.
 */
export const RunLog: React.FC<{ runId: string; defaultOpen?: boolean }> = ({
  runId,
  defaultOpen = false,
}) => {
  const lines = useTransferState((state) => state.logs[runId]) ?? NO_LINES;
  const [isOpen, setIsOpen] = React.useState(defaultOpen);
  const end = React.useRef<HTMLDivElement>(null);
  const box = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    // Lines that arrived while this window was elsewhere are on disk.
    let current = true;
    getRunLog(runId)
      .then((stored) => {
        const shown = transferStore.getState().logs[runId] ?? NO_LINES;
        if (current && stored.length > shown.length) {
          transferStore.setLog(runId, stored);
        }
        return undefined;
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [runId]);

  React.useEffect(() => {
    // Follow the log while the user is at its end.
    const element = box.current;
    if (!isOpen || !element) return;
    const nearEnd =
      element.scrollHeight - element.scrollTop - element.clientHeight < 80;
    if (nearEnd) end.current?.scrollIntoView({ block: 'end' });
  }, [lines.length, isOpen]);

  return (
    <Box
      sx={{
        border: 1,
        borderColor: 'divider',
        borderRadius: 1,
        overflow: 'hidden',
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          px: 1.5,
          py: 0.5,
          cursor: 'pointer',
          bgcolor: 'action.hover',
        }}
        onClick={() => setIsOpen((open) => !open)}
        data-testid="transfer-log-toggle"
      >
        {isOpen ? (
          <ExpandLess fontSize="small" />
        ) : (
          <ExpandMore fontSize="small" />
        )}
        <Typography variant="body2" sx={{ fontWeight: 500, flex: 1 }}>
          Rosetta CLI output
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {lines.length} lines
        </Typography>
        <Tooltip title="Copy the output">
          <span>
            <IconButton
              size="small"
              disabled={lines.length === 0}
              onClick={(event) => {
                event.stopPropagation();
                copyText(lines.join('\n'));
                toast.info('Output copied');
              }}
            >
              <ContentCopy sx={{ fontSize: 14 }} />
            </IconButton>
          </span>
        </Tooltip>
      </Box>
      {isOpen && (
        <Box
          ref={box}
          sx={{
            maxHeight: 280,
            overflow: 'auto',
            px: 1.5,
            py: 1,
            fontFamily: 'monospace',
            fontSize: 12,
            lineHeight: 1.5,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}
          data-testid="transfer-log"
        >
          {lines.length === 0 ? (
            <Typography variant="caption" color="text.secondary">
              Nothing printed yet.
            </Typography>
          ) : (
            lines.map((line, index) => (
              // Lines are only ever added at the end.
              // eslint-disable-next-line react/no-array-index-key
              <div key={index}>{line || ' '}</div>
            ))
          )}
          <div ref={end} />
        </Box>
      )}
    </Box>
  );
};
