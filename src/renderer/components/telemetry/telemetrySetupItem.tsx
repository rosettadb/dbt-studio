import React from 'react';
import {
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  Typography,
} from '@mui/material';
import type {
  SetupChoiceProps,
  SetupItem,
} from '../../../extensionApi/renderer';
import { telemetryRendererService } from '../../services/telemetry.service';

export interface TelemetrySetupState {
  usageEnabled: boolean;
  crashEnabled: boolean;
}

const TelemetryChoice: React.FC<SetupChoiceProps<TelemetrySetupState>> = ({
  state,
  setState,
  onDone,
}) => (
  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
    <Typography variant="caption" color="text.secondary">
      Share anonymous usage and scrubbed crash diagnostics to help improve
      Studio. Never SQL, credentials, file paths, or AI prompts. Change anytime
      in Settings.
    </Typography>
    <Box sx={{ display: 'flex', flexDirection: 'column' }}>
      <FormControlLabel
        sx={{ my: -0.25 }}
        control={
          <Checkbox
            size="small"
            checked={state.usageEnabled}
            data-testid="setup-telemetry-usage-checkbox"
            onChange={(_event, checked) =>
              setState((previous) => ({ ...previous, usageEnabled: checked }))
            }
          />
        }
        label={
          <Typography variant="body2">Anonymous usage analytics</Typography>
        }
      />
      <FormControlLabel
        sx={{ my: -0.25 }}
        control={
          <Checkbox
            size="small"
            checked={state.crashEnabled}
            data-testid="setup-telemetry-crash-checkbox"
            onChange={(_event, checked) =>
              setState((previous) => ({ ...previous, crashEnabled: checked }))
            }
          />
        }
        label={
          <Typography variant="body2">Crash &amp; error diagnostics</Typography>
        }
      />
    </Box>
    <Box sx={{ pt: 0.5 }}>
      <Button
        variant="contained"
        size="small"
        data-testid="setup-continue-privacy"
        onClick={() => onDone()}
      >
        OK
      </Button>
    </Box>
  </Box>
);

const summarizeChoice = (state: TelemetrySetupState): string => {
  if (state.usageEnabled && state.crashEnabled) {
    return 'Usage analytics + crash diagnostics';
  }
  if (state.usageEnabled) return 'Usage analytics only';
  if (state.crashEnabled) return 'Crash diagnostics only';
  return 'Disabled (off)';
};

export const saveTelemetrySetupChoice = async (
  state: TelemetrySetupState,
): Promise<void> => {
  try {
    await telemetryRendererService.setConsent({
      usageEnabled: Boolean(state.usageEnabled),
      crashEnabled: Boolean(state.crashEnabled),
      consentPrompted: true,
    });
  } catch {
    // Never block Setup completion if telemetry IPC fails.
  }
};

export const telemetrySetupItem: SetupItem<TelemetrySetupState> = {
  id: 'telemetry',
  order: 900,
  initialState: {
    usageEnabled: true,
    crashEnabled: true,
  },
  choices: [
    {
      id: 'privacy',
      title: () => 'Privacy & Telemetry',
      doneTitle: 'Privacy & Telemetry',
      summary: summarizeChoice,
      Component: TelemetryChoice,
    },
  ],
  install: () => null,
};
