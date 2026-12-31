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

type SetState = SetupChoiceProps<TelemetrySetupState>['setState'];

const showSavedChoice = (setState: SetState) =>
  getTelemetryChoice()
    .then(({ needsAnswer, choice }) =>
      needsAnswer ? undefined : setState(() => ({ choice, isAnswered: true })),
    )
    .catch(() => undefined);

/** Whether it was saved. The user is told when it was not. */
const save = async (choice: TelemetryChoice): Promise<boolean> => {
  try {
    await saveTelemetryChoice(choice);
    return true;
  } catch {
    toast.error('Failed to save your choice.');
    return false;
  }
};

const TelemetryQuestion: React.FC<SetupChoiceProps<TelemetrySetupState>> = ({
  state: { choice, isAnswered },
  setState,
  onDone,
}) => (
  <Box>
    <TelemetryChoiceFields
      choice={choice}
      onChange={async (changed) => {
        setState((previous) => ({ ...previous, choice: changed }));
        // Opened again with Change: the wizard can go on without Continue.
        if (isAnswered && !(await save(changed))) showSavedChoice(setState);
      }}
    />
    <Button
      variant="outlined"
      size="small"
      data-testid="setup-continue-telemetry"
      onClick={async () => {
        // Saved right away, so the installs that follow are counted too.
        if (!(await save(choice))) return;
        setState(() => ({ choice, isAnswered: true }));
        onDone();
      }}
      sx={{ mt: 1 }}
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
  load: showSavedChoice,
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
