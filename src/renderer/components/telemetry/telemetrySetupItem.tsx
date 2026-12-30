import React from 'react';
import { Box, Button } from '@mui/material';
import { toast } from 'react-toastify';
import type {
  SetupChoiceProps,
  SetupItem,
} from '../../../extensionApi/renderer';
import {
  getTelemetryChoice,
  saveTelemetryChoice,
} from '../../services/telemetry.service';
import type { TelemetryChoice } from '../../../types/telemetry';
import { TelemetryChoiceFields } from './TelemetryChoiceFields';

type TelemetrySetupState = { choice: TelemetryChoice; isAnswered: boolean };

const save = (choice: TelemetryChoice) =>
  saveTelemetryChoice(choice).catch(() =>
    toast.error('Failed to save your choice.'),
  );

const TelemetryQuestion: React.FC<SetupChoiceProps<TelemetrySetupState>> = ({
  state: { choice, isAnswered },
  setState,
  onDone,
}) => (
  <Box>
    <TelemetryChoiceFields
      choice={choice}
      onChange={(changed) => {
        setState((previous) => ({ ...previous, choice: changed }));
        // Opened again with Change: the wizard can go on without Continue.
        if (isAnswered) save(changed);
      }}
    />
    <Button
      variant="outlined"
      size="small"
      data-testid="setup-continue-telemetry"
      onClick={() => {
        setState((previous) => ({ ...previous, isAnswered: true }));
        // Saved right away, so the installs that follow are counted too.
        save(choice);
        onDone();
      }}
      sx={{ mt: 1.5 }}
    >
      Continue
    </Button>
  </Box>
);

const summaryOf = ({ choice: { usage, crash } }: TelemetrySetupState) => {
  if (usage && crash) return 'Usage and crashes';
  if (usage) return 'Usage';
  if (crash) return 'Crashes';
  return 'Nothing';
};

/** Studio's own setup item: what the user wants to share, asked last. */
export const telemetrySetupItem: SetupItem<TelemetrySetupState> = {
  id: 'telemetry',
  order: 600,
  initialState: { choice: { usage: true, crash: true }, isAnswered: false },
  // Answered before the wizard was closed halfway: that answer is shown.
  load: (setState) => {
    getTelemetryChoice()
      .then(({ needsAnswer, choice }) =>
        needsAnswer
          ? undefined
          : setState(() => ({ choice, isAnswered: true })),
      )
      .catch(() => undefined);
  },
  choices: [
    {
      id: 'telemetry',
      title: () => 'Help improve Rosetta DBT Studio',
      doneTitle: 'What you share',
      summary: summaryOf,
      Component: TelemetryQuestion,
    },
  ],
  install: () => null,
};
