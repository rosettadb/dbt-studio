import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { telemetrySetupItem } from '../../../src/renderer/components/telemetry/telemetrySetupItem';
import { TelemetrySettings } from '../../../src/renderer/components/settings/TelemetrySettings';
import { telemetryRendererService } from '../../../src/renderer/services/telemetry.service';
import type { TelemetryState } from '../../../src/types/telemetry';

const baseState = (
  overrides: Partial<TelemetryState> = {},
): TelemetryState => ({
  usageEnabled: false,
  crashEnabled: false,
  effectiveUsageEnabled: false,
  effectiveCrashEnabled: false,
  usageLocked: false,
  crashLocked: false,
  locked: false,
  overrideReason: null,
  consentPrompted: false,
  installationId: '11111111-2222-4333-8444-555555555555',
  endpoint: 'https://telemetry.rosettadb.io',
  isCustomEndpoint: false,
  isDebugDryRun: false,
  queuedCount: 0,
  ...overrides,
});

describe('Telemetry UI components', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('preselects both telemetry options in Setup and confirms via OK', () => {
    expect(telemetrySetupItem.initialState).toEqual({
      usageEnabled: true,
      crashEnabled: true,
    });

    const ChoiceComponent = telemetrySetupItem.choices[0].Component;
    const onDone = jest.fn();
    render(
      <ChoiceComponent
        state={telemetrySetupItem.initialState}
        setState={jest.fn()}
        onDone={onDone}
      />,
    );

    const usageCheckbox = screen
      .getByTestId('setup-telemetry-usage-checkbox')
      .querySelector('input') as HTMLInputElement;
    const crashCheckbox = screen
      .getByTestId('setup-telemetry-crash-checkbox')
      .querySelector('input') as HTMLInputElement;
    expect(usageCheckbox.checked).toBe(true);
    expect(crashCheckbox.checked).toBe(true);

    const okBtn = screen.getByTestId('setup-continue-privacy');
    expect(okBtn).toHaveTextContent('OK');
    fireEvent.click(okBtn);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('renders TelemetrySettings override alert when DO_NOT_TRACK locks telemetry and loads Audit Log on click', async () => {
    jest.spyOn(telemetryRendererService, 'getState').mockResolvedValue(
      baseState({
        locked: true,
        usageLocked: true,
        crashLocked: true,
        overrideReason: 'env_var',
      }),
    );
    const auditSpy = jest
      .spyOn(telemetryRendererService, 'getAuditLog')
      .mockResolvedValue([
        {
          id: 'entry-1',
          timestamp: '2026-12-18T14:00:00.000Z',
          category: 'usage',
          eventNames: ['app.launched'],
          endpoint: 'https://telemetry.rosettadb.io/v1/events',
          status: 'sent',
          payload: { schema_version: 1, events: [] },
        },
      ]);

    render(<TelemetrySettings />);

    expect(
      await screen.findByTestId('telemetry-override-alert'),
    ).toHaveTextContent('DO_NOT_TRACK=1');

    fireEvent.click(screen.getByTestId('telemetry-toggle-audit-btn'));

    await waitFor(() => {
      expect(auditSpy).toHaveBeenCalled();
    });
    expect(await screen.findByText('app.launched')).toBeInTheDocument();
  });
});
