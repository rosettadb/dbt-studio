import React from 'react';
import { Alert, Box, IconButton, Tooltip, Typography } from '@mui/material';
import ContentCopy from '@mui/icons-material/ContentCopy';
import { toast } from 'react-toastify';
import { copyText } from '../../../../extensionApi/studio/clipboard';
import type { TransferPlan } from '../../shared/transferTypes';

/**
 * The statements the transfer runs on the target before it copies rows:
 * what creates the tables, and what would be dropped.
 */
export const StatementsPanel: React.FC<{
  plan: TransferPlan;
  targetName: string;
}> = ({ plan, targetName }) => (
  <Box
    sx={{
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      gap: 1,
      minHeight: 0,
    }}
  >
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
      <Typography variant="subtitle2" sx={{ flex: 1 }}>
        Run on {targetName} before the rows are copied
        {plan.drops > 0
          ? `: ${plan.drops} of the changes ${
              plan.drops === 1 ? 'drops' : 'drop'
            } something`
          : ''}
      </Typography>
      <Tooltip title="Copy the statements">
        <IconButton
          size="small"
          onClick={() => {
            copyText(plan.ddl);
            toast.info('Statements copied');
          }}
        >
          <ContentCopy sx={{ fontSize: 14 }} />
        </IconButton>
      </Tooltip>
    </Box>
    {plan.drops > 0 && (
      <Alert severity="warning" data-testid="transfer-drop-warning">
        The Rosetta CLI makes the target match the source: what is in a schema
        of the same name on the target but not in the source is dropped. Look
        for DROP in the statements below.
      </Alert>
    )}
    <Box
      component="pre"
      sx={{
        m: 0,
        p: 1.5,
        flex: 1,
        minHeight: 0,
        border: 1,
        borderColor: 'divider',
        borderRadius: 1,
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
);
