import React from 'react';
import { Box } from '@mui/material';
import type { StatusBarItem } from '../../../extensionApi/renderer';
import { useGetSettingsWithDatabaseInfo } from '../../../extensionApi/studio/controllers';
import { rosettaIcon } from '../../../extensionApi/studio/icons';
import {
  STATUS_BAR_FONT_SIZE,
  StatusBarValue,
} from '../../../extensionApi/studio/statusBar';

const RosettaStatus: React.FC = () => {
  const { data: settings } = useGetSettingsWithDatabaseInfo();
  const rosettaVersion = settings?.rosettaVersion;
  // Nothing while the CLI is not installed.
  if (!rosettaVersion || rosettaVersion === '—') return null;
  return (
    <StatusBarValue
      icon={
        // The Rosetta logo is an orange PNG; using it as a mask paints
        // its shape in the text color so it matches the other logos.
        <Box
          sx={{
            width: STATUS_BAR_FONT_SIZE,
            height: STATUS_BAR_FONT_SIZE,
            bgcolor: 'currentColor',
            mask: `url(${rosettaIcon}) center / contain no-repeat`,
          }}
        />
      }
      label="Rosetta"
      value={rosettaVersion}
      tooltip="Rosetta CLI version"
    />
  );
};

/** The installed Rosetta CLI version, after DuckDB in the status bar. */
export const rosettaStatusBarItem: StatusBarItem = {
  id: 'rosetta',
  order: 400,
  Component: RosettaStatus,
};
