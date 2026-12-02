import React from 'react';
import { Switch } from '@mui/material';
import { HistoryOutlined } from '@mui/icons-material';
import { SettingsType } from '../../../types/backend';
import { useRefreshDuckDbMetadata } from '../../controllers/settings.controller';
import { DuckDBWorkspaceCard } from './DuckDBWorkspaceCard';
import { SettingsRow, SettingsSection, SettingsStack } from './SettingsLayout';

type Props = {
  settings: SettingsType;
  onSettingsChange: (name: string, value: boolean) => Promise<void>;
};

export const DuckDBSettings: React.FC<Props> = ({
  settings,
  onSettingsChange,
}) => {
  const { mutateAsync: refreshMetadata } = useRefreshDuckDbMetadata();
  // Missing means on: the 1.x settings are the default.
  const legacySqlCompat = settings.duckdbLegacySqlCompat !== false;
  const [saving, setSaving] = React.useState(false);

  const handleLegacySqlCompatChange = async (checked: boolean) => {
    setSaving(true);
    try {
      await onSettingsChange('duckdbLegacySqlCompat', checked);
      // Saving re-opens main.duckdb with the new settings.
      await refreshMetadata();
    } catch {
      // onSettingsChange already reverted and showed the error
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsStack>
      <DuckDBWorkspaceCard />
      <SettingsSection
        title="SQL Compatibility"
        icon={<HistoryOutlined />}
        description="Studio runs DuckDB 2.0. These settings apply to the SQL editor, notebooks, DuckLake and Cloud Explorer. dbt models run in dbt's own DuckDB and don't use them."
      >
        <SettingsRow
          label="DuckDB 1.x SQL compatibility"
          description="Keeps SQL written for DuckDB 1.x working: x -> x + 1 lambdas, full-string ~ matching, NULL for // and % by zero, transactions that survive an error, and typed NULL columns. Turn off to get DuckDB 2.0 behaviour, which is what dbt on DuckDB 2.x uses."
        >
          <Switch
            size="small"
            checked={legacySqlCompat}
            disabled={saving}
            onChange={(e) => handleLegacySqlCompatChange(e.target.checked)}
            inputProps={{ 'aria-label': 'DuckDB 1.x SQL compatibility' }}
          />
        </SettingsRow>
      </SettingsSection>
    </SettingsStack>
  );
};
