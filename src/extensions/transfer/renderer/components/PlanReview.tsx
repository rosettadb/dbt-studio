import React from 'react';
import {
  Alert,
  Box,
  Button,
  FormControlLabel,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { toast } from 'react-toastify';
import { useRunAction } from '../../../../extensionApi/studio/runActions';
import type { TransferOptions, TransferRun } from '../../shared/transferTypes';
import { messageOf, startTransfer } from '../transfer.service';
import { transferStore } from '../transferStore';

/**
 * What the transfer will do to the target, before it does it: the tables
 * it copies into and the statements that create them. The user decides
 * here whether existing things on the target may be dropped.
 */
export const PlanReview: React.FC<{
  run: TransferRun;
  onDiscard: () => void;
}> = ({ run, onDiscard }) => {
  const plan = run.plan!;
  const [options, setOptions] = React.useState<TransferOptions>(run.options);
  const [batchSizeText, setBatchSizeText] = React.useState(
    String(run.options.batchSize),
  );
  const [isStarting, setIsStarting] = React.useState(false);

  const batchSize = Number(batchSizeText);
  const batchSizeError =
    !Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1_000_000
      ? 'A whole number from 1 to 1,000,000'
      : null;
  const refusedBySafeMode = options.safeMode && plan.drops > 0;
  let blocked: string | null = null;
  if (batchSizeError) blocked = 'The batch size is not valid.';
  else if (refusedBySafeMode) {
    blocked =
      'Safe mode is on and the changes would drop something. Switch it off to allow that, or copy into another target.';
  }

  const start = async () => {
    if (blocked || isStarting) return;
    setIsStarting(true);
    try {
      transferStore.applyRun(
        await startTransfer(run.id, { ...options, batchSize }),
      );
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setIsStarting(false);
    }
  };

  useRunAction({
    id: 'transfer.start',
    label: 'Start Transfer',
    run: start,
    isRunning: isStarting,
    disabled: Boolean(blocked),
    tooltip: blocked ?? undefined,
    // The run in front, before the screen's own action.
    priority: 100,
  });

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
      <Box>
        <Typography variant="subtitle2">
          {plan.tables.length} {plan.tables.length === 1 ? 'table' : 'tables'}{' '}
          will be filled on {run.target.name}
        </Typography>
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{ wordBreak: 'break-word' }}
          data-testid="transfer-plan-tables"
        >
          {plan.tables.join(', ')}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          Only empty tables are filled: a table on the target that already has
          rows is skipped.
        </Typography>
      </Box>

      {plan.changes === 0 ? (
        <Alert severity="success">
          The tables are already there as they should be. Nothing has to change
          on the target before the rows are copied.
        </Alert>
      ) : (
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
            These statements are run on {run.target.name} first
            {plan.drops > 0
              ? `: ${plan.drops} of the changes ${
                  plan.drops === 1 ? 'drops' : 'drop'
                } something`
              : ''}
          </Typography>
          {plan.drops > 0 && (
            <Alert
              severity="warning"
              sx={{ mb: 1 }}
              data-testid="transfer-drop-warning"
            >
              The Rosetta CLI makes the target match the source: what is in a
              schema of the same name on the target but not in the source is
              dropped. Look for DROP in the statements below.
            </Alert>
          )}
          <Box
            component="pre"
            sx={{
              m: 0,
              p: 1.5,
              border: 1,
              borderColor: 'divider',
              borderRadius: 1,
              maxHeight: 260,
              overflow: 'auto',
              fontFamily: 'monospace',
              fontSize: 12,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
            data-testid="transfer-plan-ddl"
          >
            {plan.ddl}
          </Box>
        </Box>
      )}

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box>
          <FormControlLabel
            control={
              <Switch
                checked={options.safeMode}
                onChange={(event) =>
                  setOptions((current) => ({
                    ...current,
                    safeMode: event.target.checked,
                  }))
                }
                inputProps={
                  {
                    'data-testid': 'transfer-safe-mode',
                  } as React.InputHTMLAttributes<HTMLInputElement>
                }
              />
            }
            label="Safe mode: never drop anything on the target"
          />
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ display: 'block' }}
          >
            On, the transfer is refused as a whole when a change would drop a
            table, a column or a key. Off, those changes are made.
          </Typography>
          {refusedBySafeMode && (
            <Alert severity="info" sx={{ mt: 1 }}>
              With safe mode on this transfer will not start: {plan.drops}{' '}
              {plan.drops === 1 ? 'change drops' : 'changes drop'} something.
            </Alert>
          )}
        </Box>
        <TextField
          size="small"
          label="Rows per batch"
          value={batchSizeText}
          onChange={(event) => setBatchSizeText(event.target.value)}
          error={Boolean(batchSizeError)}
          helperText={
            batchSizeError ??
            'Rows read and written at a time. Progress is reported once per batch.'
          }
          sx={{ maxWidth: 320 }}
          inputProps={{
            inputMode: 'numeric',
            'data-testid': 'transfer-batch-size',
          }}
        />
      </Box>

      <Box sx={{ display: 'flex', gap: 1 }}>
        <Tooltip title={blocked ?? ''}>
          <span>
            <Button
              variant="contained"
              onClick={start}
              disabled={Boolean(blocked) || isStarting}
              data-testid="transfer-start"
            >
              Start transfer
            </Button>
          </span>
        </Tooltip>
        <Button onClick={onDiscard}>Discard</Button>
      </Box>
    </Box>
  );
};
