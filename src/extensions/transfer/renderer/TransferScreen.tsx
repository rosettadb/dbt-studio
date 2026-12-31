import React from 'react';
import { Box } from '@mui/material';
import { AppLayout } from '../../../extensionApi/studio/layout';
import { NewTransfer } from './components/NewTransfer';
import { RunView } from './components/RunView';
import { TransferSidebar } from './components/TransferSidebar';
import { listRuns } from './transfer.service';
import { transferStore, useTransferState } from './transferStore';

/**
 * The Transfer screen: a new transfer or one of the earlier ones in the
 * main area, the list of them in the side panel. What is shown lives in
 * `transferStore`, so a transfer that is running is still there after a
 * visit to another screen.
 */
const TransferScreen: React.FC = () => {
  const run = useTransferState((state) =>
    state.runs.find((candidate) => candidate.id === state.selectedRunId),
  );

  React.useEffect(() => {
    // What ran while this window was elsewhere, or before Studio was restarted.
    listRuns()
      .then((runs) => transferStore.setRuns(runs))
      .catch(() => undefined);
  }, []);

  return (
    <AppLayout panelTitle="Transfer" sidebarContent={<TransferSidebar />}>
      <Box
        sx={{ height: '100%', overflow: 'auto' }}
        data-testid="transfer-screen"
      >
        {run ? <RunView key={run.id} run={run} /> : <NewTransfer />}
      </Box>
    </AppLayout>
  );
};

export default TransferScreen;
