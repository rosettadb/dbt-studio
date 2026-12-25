import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  LinearProgress,
  Typography,
} from '@mui/material';
import ArrowForward from '@mui/icons-material/ArrowForward';
import { toast } from 'react-toastify';
import { useRunAction } from '../../../../extensionApi/studio/runActions';
import { useExtensionExports } from '../../../../extensionApi/studio/extensionExports';
import { ConfirmationModal } from '../../../../extensionApi/studio/modals';
import { overallProgress } from '../../shared/transferProgress';
import { isRunActive, type TransferRun } from '../../shared/transferTypes';
import { cancelTransfer, deleteRun, messageOf } from '../transfer.service';
import { transferStore } from '../transferStore';
import { EndpointLabel } from './EndpointLabel';
import { PlanReview } from './PlanReview';
import { RunLog } from './RunLog';
import { TableProgressList } from './TableProgressList';
import {
  formatDuration,
  formatRows,
  formatWhen,
  runStatusLabel,
  runStatusTone,
} from './statusText';

const SQL_EXTENSION_ID = 'rosetta.sql';

const stepColor = (current: boolean, reached: boolean): string => {
  if (current) return 'primary';
  return reached ? 'text.primary' : 'text.disabled';
};

const Steps: React.FC<{ run: TransferRun }> = ({ run }) => {
  const steps: Array<{ id: TransferRun['step']; label: string }> = [
    { id: 'extract', label: 'Read source' },
    { id: 'plan', label: 'Plan changes' },
    { id: 'apply', label: 'Create tables' },
    { id: 'copy', label: 'Copy rows' },
  ];
  const position = steps.findIndex((step) => step.id === run.step);
  const isDone = run.status === 'completed';
  return (
    <Box
      sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}
    >
      {steps.map((step, index) => {
        const reached = index < position || isDone;
        const current = index === position && !isDone;
        return (
          <React.Fragment key={step.id}>
            {index > 0 && (
              <Box sx={{ width: 24, height: '1px', bgcolor: 'divider' }} />
            )}
            <Typography
              variant="caption"
              sx={{ fontWeight: current ? 600 : 400 }}
              color={stepColor(current, reached)}
            >
              {index + 1}. {step.label}
            </Typography>
          </React.Fragment>
        );
      })}
    </Box>
  );
};

/** What a running transfer is doing right now, in a sentence. */
const activityOf = (run: TransferRun): string => {
  if (run.step === 'apply') return `Creating the tables on ${run.target.name}…`;
  const counting = run.progress.find((table) => table.status === 'counting');
  // Counting a large table takes a while: say so, or it looks stuck.
  if (counting) return `Getting the row count of ${counting.name}…`;
  const copying = run.progress.find((table) => table.status === 'copying');
  return copying ? `Copying ${copying.name}…` : 'Copying rows…';
};

/** One transfer: what it is doing, what it will do, or how it ended. */
export const RunView: React.FC<{ run: TransferRun }> = ({ run }) => {
  const navigate = useNavigate();
  const sqlEditor = useExtensionExports(SQL_EXTENSION_ID);
  const [isConfirmingStop, setIsConfirmingStop] = React.useState(false);
  const [isStopping, setIsStopping] = React.useState(false);
  const active = isRunActive(run);

  const stop = async () => {
    setIsConfirmingStop(false);
    setIsStopping(true);
    try {
      await cancelTransfer(run.id);
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setIsStopping(false);
    }
  };

  const discard = async () => {
    try {
      await deleteRun(run.id);
      transferStore.removeRun(run.id);
    } catch (error) {
      toast.error(messageOf(error));
    }
  };

  const again = () => {
    transferStore.setDraft({
      sourceId: run.source.connectionId,
      targetId: run.target.connectionId,
      tables: run.tables.length > 0 ? run.tables : null,
    });
    transferStore.select(null);
  };

  // While something runs the Run button of the top bar is its Stop.
  useRunAction(
    active
      ? {
          id: 'transfer.running',
          label: 'Transfer',
          run: () => undefined,
          stop: () => setIsConfirmingStop(true),
          isRunning: true,
          priority: 100,
        }
      : null,
  );

  const countingTable = run.progress.find(
    (table) => table.status === 'counting',
  );
  const done = overallProgress(run.progress);
  const tone = runStatusTone(run);

  return (
    <Box
      sx={{
        p: 3,
        maxWidth: 960,
        display: 'flex',
        flexDirection: 'column',
        gap: 2.5,
      }}
      data-testid="transfer-run"
      data-status={run.status}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1.5,
          flexWrap: 'wrap',
        }}
      >
        <EndpointLabel name={run.source.name} type={run.source.type} />
        <ArrowForward sx={{ fontSize: 18, color: 'text.secondary' }} />
        <EndpointLabel name={run.target.name} type={run.target.type} />
        <Box sx={{ flex: 1 }} />
        <Chip
          size="small"
          color={tone === 'default' ? undefined : tone}
          variant={active ? 'filled' : 'outlined'}
          label={runStatusLabel(run)}
          data-testid="transfer-run-status"
        />
      </Box>
      <Box
        sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}
      >
        <Steps run={run} />
        <Box sx={{ flex: 1 }} />
        <Typography variant="caption" color="text.secondary">
          {formatWhen(run.createdAt)}
          {run.startedAt && run.finishedAt
            ? ` · ${formatDuration(run.finishedAt - run.startedAt)}`
            : ''}
          {run.tables.length > 0
            ? ` · ${run.tables.length} picked ${run.tables.length === 1 ? 'table' : 'tables'}`
            : ' · all tables'}
        </Typography>
      </Box>

      {run.status === 'preparing' && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <CircularProgress size={18} />
          <Typography variant="body2">
            {run.step === 'plan'
              ? `Working out what has to change on ${run.target.name}…`
              : `Reading the tables of ${run.source.name} and translating them for ${run.target.name}…`}
          </Typography>
        </Box>
      )}

      {run.status === 'ready' && run.plan && (
        <PlanReview run={run} onDiscard={discard} />
      )}

      {run.status === 'running' && (
        <Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
            <Typography
              variant="body2"
              sx={{ flex: 1 }}
              data-testid="transfer-activity"
            >
              {activityOf(run)}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {run.progress.length > 0 ? `${Math.round(done * 100)}%` : ''}
            </Typography>
          </Box>
          <LinearProgress
            sx={{ height: 6, borderRadius: 1 }}
            // Before the first table is planned, and while a count runs,
            // there is nothing to measure: the bar only shows that it works.
            variant={
              run.step === 'apply' || run.progress.length === 0 || countingTable
                ? 'indeterminate'
                : 'determinate'
            }
            value={Math.round(done * 100)}
          />
        </Box>
      )}

      {run.status === 'failed' && (
        <Alert
          severity="error"
          sx={{ whiteSpace: 'pre-wrap' }}
          data-testid="transfer-error"
        >
          {run.error ?? 'The transfer failed.'}
        </Alert>
      )}
      {run.status === 'cancelled' && (
        <Alert severity="info">
          The transfer was stopped. Tables that were already copied stay copied;
          the table that was being copied is empty again.
        </Alert>
      )}
      {run.status === 'completed' && run.summary && (
        <Alert
          severity={run.summary.failed > 0 ? 'warning' : 'success'}
          data-testid="transfer-summary"
        >
          {run.summary.copied} {run.summary.copied === 1 ? 'table' : 'tables'}{' '}
          copied ({formatRows(run.summary.rows)} rows), {run.summary.skipped}{' '}
          skipped, {run.summary.failed} failed.
          {run.summary.failed > 0
            ? ' A failed table is left empty; the reason is under its name.'
            : ''}
          {run.summary.skipped > 0
            ? ' A skipped table already had rows on the target.'
            : ''}
        </Alert>
      )}

      {run.progress.length > 0 && <TableProgressList tables={run.progress} />}

      <RunLog
        key={run.id}
        runId={run.id}
        defaultOpen={run.status === 'preparing' || run.status === 'failed'}
      />

      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        {active && (
          <Button
            color="error"
            variant="outlined"
            onClick={() => setIsConfirmingStop(true)}
            disabled={isStopping}
            data-testid="transfer-stop"
          >
            {isStopping ? 'Stopping…' : 'Stop'}
          </Button>
        )}
        {!active && run.status !== 'ready' && (
          <>
            {run.status === 'completed' && sqlEditor !== undefined && (
              <Button
                variant="contained"
                onClick={() =>
                  navigate('/app/sql', {
                    state: { open: { connectionId: run.target.connectionId } },
                  })
                }
              >
                Open {run.target.name} in SQL Editor
              </Button>
            )}
            <Button
              variant="outlined"
              onClick={again}
              data-testid="transfer-again"
            >
              Transfer again
            </Button>
            <Button onClick={() => transferStore.select(null)}>
              New transfer
            </Button>
          </>
        )}
      </Box>

      <ConfirmationModal
        isOpen={isConfirmingStop}
        onClose={() => setIsConfirmingStop(false)}
        onConfirm={stop}
        title="Stop the transfer?"
        question="Tables that were already copied stay copied. The table that is being copied right now is left empty."
      />
    </Box>
  );
};
