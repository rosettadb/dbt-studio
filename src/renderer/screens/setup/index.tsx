import React from 'react';
import {
  Box,
  Button,
  Step,
  StepContent,
  StepLabel,
  Stepper,
  Typography,
} from '@mui/material';
import { useUpdateSettings } from '../../controllers';
import { SetupInstallProgress } from '../../components/setupInstallProgress';
import type { SetupInstallRow } from '../../components/setupInstallProgress';
import { flowfileSetupItem } from '../../components/flowfileSetup/flowfileSetupItem';
import {
  saveTelemetrySetupChoice,
  telemetrySetupItem,
  type TelemetrySetupState,
} from '../../components/telemetry/telemetrySetupItem';
import { telemetryRendererService } from '../../services/telemetry.service';
import { client } from '../../config/client';
import { settingsServices } from '../../services';
import type { SetupChoice, SetupItem } from '../../../extensionApi/renderer';
import { setupItems } from '../../../extensionHost/renderer/contributions.renderer';
import { useRegistry } from '../../../extensionHost/renderer/registry.renderer';

// Studio's own item, asked after those of extensions (dbt asks which dbt to
// install), followed by optional Privacy & Telemetry consent.
setupItems.add(flowfileSetupItem);
setupItems.add(telemetrySetupItem);

const CHOICES_STEP = 0;
const INSTALL_STEP = 1;
const STEP_COUNT = 2;

// A question of page 1 with the item it belongs to.
type WizardChoice = { item: SetupItem; choice: SetupChoice };

const Setup: React.FC = () => {
  const { mutateAsync: updateSettings } = useUpdateSettings();
  const items = useRegistry(setupItems);
  // The questions of every item, asked one after another in a vertical
  // stepper.
  const choices: WizardChoice[] = items.flatMap((item) =>
    item.choices.map((choice) => ({ item, choice })),
  );
  const [currentStep, setCurrentStep] = React.useState(CHOICES_STEP);
  // The open choice (choices.length when all are done) and how many are done.
  const [openChoice, setOpenChoice] = React.useState(0);
  const [completedChoices, setCompletedChoices] = React.useState(0);
  // The answers, per item.
  const [states, setStates] = React.useState<Record<string, unknown>>({});
  const [isInstalling, setIsInstalling] = React.useState(false);
  const setupStartedAtRef = React.useRef<number>(Date.now());

  React.useEffect(() => {
    telemetryRendererService.track('setup.started', {});
  }, []);

  const stateOf = (item: SetupItem) =>
    item.id in states ? states[item.id] : item.initialState;
  const updateState = (item: SetupItem, update: (previous: any) => unknown) =>
    setStates((previous) => ({
      ...previous,
      [item.id]: update(
        item.id in previous ? previous[item.id] : item.initialState,
      ),
    }));

  React.useEffect(() => {
    // What an item needs before its questions (dbt: the versions to offer).
    items.forEach((item) => {
      item.load?.((update) => updateState(item, update));
    });
  }, []);

  // Marks a choice done and opens the next unfinished one (or none). With
  // `resetFollowing`, the choices after it start again.
  const completeChoice = (
    index: number,
    options?: { resetFollowing?: boolean },
  ) => {
    const completed = options?.resetFollowing
      ? index + 1
      : Math.max(completedChoices, index + 1);
    setCompletedChoices(completed);
    setOpenChoice(completed);
  };

  const renderChoice = ({ item, choice }: WizardChoice, index: number) => {
    const body = (
      <choice.Component
        state={stateOf(item)}
        setState={(update) => updateState(item, update)}
        onDone={(options) => completeChoice(index, options)}
      />
    );
    if (!choice.continueButton) return body;
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {body}
        <Box>
          <Button
            variant="outlined"
            size="small"
            data-testid={`setup-continue-${choice.id}`}
            onClick={() => completeChoice(index)}
          >
            Continue
          </Button>
        </Box>
      </Box>
    );
  };

  // What the items install for the answers, and the Python they need.
  const installs: SetupInstallRow[] = items.flatMap((item) => {
    const install = item.install(stateOf(item));
    return install ? [{ ...install, key: item.id }] : [];
  });
  const pythonRequirement = items
    .map((item) => item.pythonRequirement?.(stateOf(item)) ?? null)
    .reduce<{
      minMinor: number;
      neededBy: string;
    } | null>(
      (strictest, requirement) =>
        requirement && (!strictest || requirement.minMinor > strictest.minMinor)
          ? requirement
          : strictest,
      null,
    );

  const bucketSetupDuration = (seconds: number) => {
    if (seconds < 15) return '<15';
    if (seconds < 60) return '15-60';
    if (seconds < 300) return '60-300';
    return '300+';
  };

  const finishSetup = async (skipped = false) => {
    const telemetryChoice = stateOf(telemetrySetupItem) as TelemetrySetupState;
    await saveTelemetrySetupChoice(
      skipped ? { usageEnabled: false, crashEnabled: false } : telemetryChoice,
    );

    const elapsedSec = Math.max(
      0,
      Math.round((Date.now() - setupStartedAtRef.current) / 1000),
    );
    const durationBucket = bucketSetupDuration(elapsedSec);
    if (skipped) {
      telemetryRendererService.track('setup.skipped', {
        duration_bucket_s: durationBucket,
      });
    } else {
      telemetryRendererService.track('setup.completed', {
        duration_bucket_s: durationBucket,
        selected_runtimes_count: installs.length,
        skipped: false,
      });
    }

    // Load fresh settings: the installs saved new paths and versions that
    // this screen never loaded.
    const latestSettings = await settingsServices.getSettings();
    await updateSettings({ ...latestSettings, isSetup: 'true' });
    await client.get('windows:closeSetup');
  };

  return (
    <Box
      sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}
      data-testid="setup-wizard"
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: '1px solid',
          pb: 1,
          mb: 1.5,
          flexShrink: 0,
        }}
      >
        <Typography variant="h6" component="h2">
          Rosetta Studio - Setup
        </Typography>
        <Typography
          variant="body2"
          color="text.secondary"
          data-testid="setup-step-label"
        >
          Step {currentStep + 1} of {STEP_COUNT}
        </Typography>
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', pr: 0.5 }}>
        {currentStep === CHOICES_STEP && (
          <Box data-testid="setup-step-cli">
            <Stepper activeStep={openChoice} orientation="vertical">
              {choices.map((entry, index) => {
                const { item, choice } = entry;
                const isDone = index < completedChoices && index !== openChoice;
                return (
                  <Step
                    key={`${item.id}.${choice.id}`}
                    completed={isDone}
                    data-testid={`setup-choice-${choice.id}`}
                  >
                    <StepLabel
                      optional={
                        isDone && (
                          <Box
                            sx={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 1,
                            }}
                          >
                            <Typography
                              variant="body2"
                              color="text.secondary"
                              data-testid={`setup-summary-${choice.id}`}
                            >
                              {choice.summary(stateOf(item))}
                            </Typography>
                            <Button
                              size="small"
                              onClick={() => setOpenChoice(index)}
                              data-testid={`setup-change-${choice.id}`}
                              sx={{ minWidth: 0, p: 0, textTransform: 'none' }}
                            >
                              Change
                            </Button>
                          </Box>
                        )
                      }
                    >
                      <Typography sx={{ fontSize: 14, fontWeight: 500 }}>
                        {index === openChoice
                          ? choice.title(stateOf(item))
                          : choice.doneTitle}
                      </Typography>
                    </StepLabel>
                    <StepContent>{renderChoice(entry, index)}</StepContent>
                  </Step>
                );
              })}
            </Stepper>
          </Box>
        )}
        {currentStep === INSTALL_STEP && (
          <div data-testid="setup-step-install">
            <SetupInstallProgress
              installs={installs}
              pythonRequirement={pythonRequirement}
              onRunningChange={setIsInstalling}
            />
          </div>
        )}
      </Box>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          pt: 2,
          flexShrink: 0,
        }}
      >
        {currentStep !== INSTALL_STEP && (
          <Button
            variant="outlined"
            data-testid="setup-skip-btn"
            onClick={() => finishSetup(true)}
          >
            Skip Setup
          </Button>
        )}
        <Box sx={{ ml: 'auto', display: 'flex', gap: 1 }}>
          {currentStep === CHOICES_STEP && (
            <Button
              variant="contained"
              data-testid="setup-install-btn"
              disabled={completedChoices < choices.length}
              onClick={() => {
                setIsInstalling(true);
                setCurrentStep(INSTALL_STEP);
              }}
            >
              Install
            </Button>
          )}
          {currentStep === INSTALL_STEP && (
            <Button
              variant="contained"
              data-testid="setup-finish-btn"
              disabled={isInstalling}
              onClick={() => finishSetup(false)}
            >
              Finish
            </Button>
          )}
        </Box>
      </Box>
    </Box>
  );
};

export default Setup;
