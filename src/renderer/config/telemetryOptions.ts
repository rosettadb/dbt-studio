import type { TelemetryChoice } from '../../types/telemetry';

/** The two things a user can share, as the popup and the settings show them. */
export const TELEMETRY_OPTIONS: {
  key: keyof TelemetryChoice;
  label: string;
  description: string;
}[] = [
  {
    key: 'usage',
    label: 'Anonymous Usage Analytics',
    description:
      'App version, operating system, installs, and how long each tool is open.',
  },
  {
    key: 'crash',
    label: 'Crash & Error Diagnostics',
    description: 'The type of an error and where in the app it happened.',
  },
];
