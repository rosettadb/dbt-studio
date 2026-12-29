import React from 'react';
import InsertChart from '@mui/icons-material/InsertChart';
import type {
  DashboardCard,
  NavigationItem,
} from '../../../extensionApi/renderer';
import { icons } from '../../../extensionApi/studio/icons';
import {
  openRequestToSearch,
  useAnalyticsAgentWork,
} from './agentAnalyticsWork';

/** Route of the Analytics screen. */
export const ANALYTICS_SCREEN_PATH = '/app/analytics';

// Where the sidebar entry goes: the page the assistant last worked on, on
// its connection, until the user opened it; else the screen as it was left.
const useAnalyticsTargetPath = (): string => {
  const work = useAnalyticsAgentWork();
  return work
    ? `${ANALYTICS_SCREEN_PATH}?${openRequestToSearch(work)}`
    : ANALYTICS_SCREEN_PATH;
};

const AnalyticsNavIcon: React.FC = () => <InsertChart color="primary" />;

// The Analytics entry in the sidebar: right under Notebooks (400), before
// Object Explorer (500).
export const analyticsNavigationItem: NavigationItem = {
  id: 'analytics',
  path: ANALYTICS_SCREEN_PATH,
  label: 'Analytics',
  description: 'Build dashboards and charts on your connections',
  icon: AnalyticsNavIcon,
  testId: 'nav-item-analytics',
  order: 450,
  useTargetPath: useAnalyticsTargetPath,
};

const AnalyticsCardIcon: React.FC = () => (
  <img
    src={icons.analytics}
    alt="analytics"
    style={{ width: 28, height: 28, objectFit: 'contain' }}
  />
);

// The Analytics card on Home: fourth, between the SQL Editor (300) and
// Data Lake (500).
export const analyticsDashboardCard: DashboardCard = {
  id: 'analytics',
  order: 400,
  title: 'Analytics',
  category: 'BI & Viz',
  description: 'Visualize your data with powerful dashboards and charts.',
  icon: AnalyticsCardIcon,
  path: ANALYTICS_SCREEN_PATH,
  onSelect: ({ navigate, openSidebar }) => {
    openSidebar();
    navigate(ANALYTICS_SCREEN_PATH);
  },
};
