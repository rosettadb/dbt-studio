import React from 'react';
import type { StatusBarItem } from '../../../extensionApi/renderer';
import { useGetSettingsWithDatabaseInfo } from '../../../extensionApi/studio/controllers';
import { DbtMonoIcon } from '../../../extensionApi/studio/dbtMonoIcon';
import {
  STATUS_BAR_FONT_SIZE,
  StatusBarValue,
} from '../../../extensionApi/studio/statusBar';

const DbtStatus: React.FC = () => {
  const { data: settings } = useGetSettingsWithDatabaseInfo();
  return (
    <StatusBarValue
      icon={<DbtMonoIcon sx={{ fontSize: STATUS_BAR_FONT_SIZE }} />}
      label="dbt"
      value={settings?.dbtVersion || '—'}
      tooltip="dbt Core version"
    />
  );
};

/** The installed dbt version, first of the tool versions in the status bar. */
export const dbtStatusBarItem: StatusBarItem = {
  id: 'dbt',
  order: 100,
  Component: DbtStatus,
};
