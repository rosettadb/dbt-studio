import React from 'react';
import { Box, Checkbox, FormControlLabel, Typography } from '@mui/material';
import { TELEMETRY_OPTIONS } from '../../config/telemetryOptions';
import type { TelemetryChoice } from '../../../types/telemetry';

type Props = {
  choice: TelemetryChoice;
  onChange: (choice: TelemetryChoice) => void;
};

/** What can be shared, as the setup wizard and the popup ask it. */
export const TelemetryChoiceFields: React.FC<Props> = ({
  choice,
  onChange,
}) => (
  <>
    <Typography variant="body2" color="text.secondary">
      Choose what to share. We never collect SQL, credentials, file paths, or AI
      prompts. You can change this anytime in Settings.
    </Typography>
    {TELEMETRY_OPTIONS.map(({ key, label, description }) => (
      <FormControlLabel
        key={key}
        sx={{ display: 'flex', alignItems: 'flex-start', mt: 2, mr: 0 }}
        control={
          <Checkbox
            size="small"
            checked={choice[key]}
            onChange={(_event, checked) =>
              onChange({ ...choice, [key]: checked })
            }
            inputProps={{ 'aria-label': label }}
            data-testid={`telemetry-${key}-checkbox`}
            sx={{ pt: 0 }}
          />
        }
        label={
          <Box>
            <Typography variant="body1" sx={{ fontWeight: 500 }}>
              {label}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {description}
            </Typography>
          </Box>
        }
      />
    ))}
  </>
);
