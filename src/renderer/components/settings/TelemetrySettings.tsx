import React from 'react';
import { Switch } from '@mui/material';
import PrivacyTipOutlinedIcon from '@mui/icons-material/PrivacyTipOutlined';
import { toast } from 'react-toastify';
import {
  getTelemetryChoice,
  saveTelemetryChoice,
} from '../../services/telemetry.service';
import { TELEMETRY_OPTIONS } from '../../config/telemetryOptions';
import type { TelemetryChoice } from '../../../types/telemetry';
import { SettingsRow, SettingsSection, SettingsStack } from './SettingsLayout';

export const TelemetrySettings: React.FC = () => {
  const [choice, setChoice] = React.useState<TelemetryChoice | null>(null);

  React.useEffect(() => {
    getTelemetryChoice()
      .then((answer) => setChoice(answer.choice))
      .catch(() => toast.error('Failed to load the privacy settings.'));
  }, []);

  const change = async (next: TelemetryChoice) => {
    const previous = choice;
    setChoice(next);
    try {
      await saveTelemetryChoice(next);
    } catch {
      setChoice(previous);
      toast.error('Failed to save the privacy settings.');
    }
  };

  return (
    <SettingsStack>
      <SettingsSection title="Telemetry" icon={<PrivacyTipOutlinedIcon />}>
        {TELEMETRY_OPTIONS.map(({ key, label, description }) => (
          <SettingsRow key={key} label={label} description={description}>
            <Switch
              size="small"
              checked={choice?.[key] ?? false}
              disabled={!choice}
              onChange={(_event, checked) =>
                choice && change({ ...choice, [key]: checked })
              }
              inputProps={{ 'aria-label': label }}
              data-testid={`settings-telemetry-${key}-switch`}
            />
          </SettingsRow>
        ))}
      </SettingsSection>
    </SettingsStack>
  );
};
