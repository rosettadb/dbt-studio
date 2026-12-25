import React from 'react';
import SyncAlt from '@mui/icons-material/SyncAlt';
import type {
  DashboardCard,
  NavigationItem,
} from '../../../extensionApi/renderer';

/** Route of the Transfer screen. */
export const TRANSFER_SCREEN_PATH = '/app/transfer';

export const TRANSFER_NEW_COMMAND_ID = 'transfer.new';

const TransferNavIcon: React.FC = () => <SyncAlt color="primary" />;

// The Transfer entry in the sidebar: under Analytics (450), before Object
// Explorer (500).
export const transferNavigationItem: NavigationItem = {
  id: 'transfer',
  path: TRANSFER_SCREEN_PATH,
  label: 'Transfer',
  description: 'Copy tables and their data from one connection to another',
  icon: TransferNavIcon,
  testId: 'nav-item-transfer',
  order: 475,
};

const TransferCardIcon: React.FC = () => (
  <SyncAlt color="primary" sx={{ fontSize: 28 }} />
);

// The Transfer card on Home: between Pipeline (700) and ETL (800).
export const transferDashboardCard: DashboardCard = {
  id: 'transfer',
  order: 750,
  title: 'Transfer',
  category: 'Migration',
  description:
    'Copy tables and their data from one database connection to another.',
  icon: TransferCardIcon,
  path: TRANSFER_SCREEN_PATH,
};
