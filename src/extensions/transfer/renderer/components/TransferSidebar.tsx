import React from 'react';
import { Box, Button, IconButton, Tooltip, Typography } from '@mui/material';
import Add from '@mui/icons-material/Add';
import DeleteOutline from '@mui/icons-material/DeleteOutline';
import ArrowForward from '@mui/icons-material/ArrowForward';
import { toast } from 'react-toastify';
import { ConfirmationModal } from '../../../../extensionApi/studio/modals';
import { isRunActive, type TransferRun } from '../../shared/transferTypes';
import { deleteRun, messageOf } from '../transfer.service';
import { transferStore, useTransferState } from '../transferStore';
import { formatWhen, runStatusLabel, runStatusTone } from './statusText';

const dotColor: Record<string, string> = {
  info: 'info.main',
  success: 'success.main',
  warning: 'warning.main',
  error: 'error.main',
  default: 'text.disabled',
};

const RunRow: React.FC<{
  run: TransferRun;
  isSelected: boolean;
  onDelete: (run: TransferRun) => void;
}> = ({ run, isSelected, onDelete }) => (
  <Box
    onClick={() => transferStore.select(run.id)}
    sx={{
      px: 1.5,
      py: 1,
      cursor: 'pointer',
      borderLeft: 2,
      borderColor: isSelected ? 'primary.main' : 'transparent',
      bgcolor: isSelected ? 'action.selected' : 'transparent',
      '&:hover': { bgcolor: isSelected ? 'action.selected' : 'action.hover' },
      '&:hover .transfer-run-delete': { visibility: 'visible' },
    }}
    data-testid={`transfer-history-${run.id}`}
  >
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
      <Typography variant="body2" noWrap sx={{ fontWeight: 500 }}>
        {run.source.name}
      </Typography>
      <ArrowForward
        sx={{ fontSize: 12, color: 'text.secondary', flexShrink: 0 }}
      />
      <Typography variant="body2" noWrap sx={{ fontWeight: 500, flex: 1 }}>
        {run.target.name}
      </Typography>
      {!isRunActive(run) && (
        <Tooltip title="Delete this transfer from the list">
          <IconButton
            size="small"
            className="transfer-run-delete"
            sx={{ visibility: 'hidden', p: 0.25 }}
            onClick={(event) => {
              event.stopPropagation();
              onDelete(run);
            }}
            aria-label="Delete transfer"
          >
            <DeleteOutline sx={{ fontSize: 16 }} />
          </IconButton>
        </Tooltip>
      )}
    </Box>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
      <Box
        sx={{
          width: 7,
          height: 7,
          borderRadius: '50%',
          bgcolor: dotColor[runStatusTone(run)],
          flexShrink: 0,
        }}
      />
      <Typography
        variant="caption"
        color="text.secondary"
        noWrap
        sx={{ flex: 1 }}
      >
        {runStatusLabel(run)}
      </Typography>
      <Typography variant="caption" color="text.secondary" noWrap>
        {formatWhen(run.createdAt)}
      </Typography>
    </Box>
  </Box>
);

/** The side panel of the Transfer screen: a new transfer, and the ones that were run. */
export const TransferSidebar: React.FC = () => {
  const runs = useTransferState((state) => state.runs);
  const selectedRunId = useTransferState((state) => state.selectedRunId);
  const [toDelete, setToDelete] = React.useState<TransferRun | null>(null);

  const confirmDelete = async () => {
    const run = toDelete;
    setToDelete(null);
    if (!run) return;
    try {
      await deleteRun(run.id);
      transferStore.removeRun(run.id);
    } catch (error) {
      toast.error(messageOf(error));
    }
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Box sx={{ p: 1.5, borderBottom: 1, borderColor: 'divider' }}>
        <Button
          fullWidth
          size="small"
          variant={selectedRunId === null ? 'contained' : 'outlined'}
          startIcon={<Add />}
          onClick={() => transferStore.select(null)}
          data-testid="transfer-new"
        >
          New transfer
        </Button>
      </Box>
      <Box sx={{ flex: 1, overflow: 'auto' }}>
        {runs.length === 0 ? (
          <Typography
            variant="body2"
            color="text.secondary"
            sx={{ p: 2, whiteSpace: 'normal' }}
          >
            Transfers you run are listed here, with what was copied and what the
            Rosetta CLI printed.
          </Typography>
        ) : (
          runs.map((run) => (
            <RunRow
              key={run.id}
              run={run}
              isSelected={run.id === selectedRunId}
              onDelete={setToDelete}
            />
          ))
        )}
      </Box>
      <ConfirmationModal
        isOpen={toDelete !== null}
        onClose={() => setToDelete(null)}
        onConfirm={confirmDelete}
        title="Delete this transfer?"
        question="It is removed from this list together with its log. Nothing changes in the two databases."
      />
    </Box>
  );
};
