import React from 'react';
import {
  Box,
  Button,
  CircularProgress,
  LinearProgress,
  Typography,
} from '@mui/material';
import { toast } from 'react-toastify';
import type { SetupInstall } from '../../../extensionApi/renderer';
import { settingsServices } from '../../services';
import { InstallResult } from '../../../types/backend';
import { SettingsStatus } from '../settings/SettingsLayout';
import { PythonMonoIcon } from '../icon/PythonMonoIcon';

// `python` is Studio's own row; the others are the setup items' ids.
type RowKey = string;
const PYTHON_ROW: RowKey = 'python';

type RowState = {
  status: 'waiting' | 'installing' | 'done' | 'failed';
  version?: string;
  path?: string;
  error?: string;
  warning?: string;
  // What is being installed right now, and how far along.
  detail?: string;
  progress?: number;
};

type InstalledItem = { version?: string; path?: string };

const WAITING: RowState = { status: 'waiting' };

const isPythonNewEnough = (
  pythonVersion: string | undefined,
  minMinor: number,
) => {
  const [major, minor] = (pythonVersion || '').split('.').map(Number);
  return major > 3 || (major === 3 && minor >= minMinor);
};

const toInstalledItem = (result: InstallResult): InstalledItem => {
  if (!result.success) throw new Error(result.error || 'Installation failed.');
  result.warnings?.forEach((warning) => toast.warning(warning));
  return { version: result.version, path: result.path };
};

/** The install row of a setup item, under the item's id. */
export type SetupInstallRow = SetupInstall & { key: string };

type Props = {
  /** What the setup items install, in order. */
  installs: SetupInstallRow[];
  /** The oldest Python the chosen items need, if any does. */
  pythonRequirement: { minMinor: number; neededBy: string } | null;
  onRunningChange: (isRunning: boolean) => void;
};

// Installs Python and then what the setup items chose (dbt, optionally
// Flowfile) one after another. Python goes first: switching its version
// wipes everything that was pip-installed into it. The local runner ships
// with the app, so it needs no step here.
export const SetupInstallProgress: React.FC<Props> = ({
  installs,
  pythonRequirement,
  onRunningChange,
}) => {
  const installKeys: RowKey[] = [
    PYTHON_ROW,
    ...installs.map((install) => install.key),
  ];
  const installByKey = new Map(
    installs.map((install) => [install.key, install]),
  );
  const rowLabel = (key: RowKey) =>
    key === PYTHON_ROW ? 'Python' : (installByKey.get(key)?.label ?? key);
  const rowIcon = (key: RowKey) =>
    key === PYTHON_ROW ? (
      <PythonMonoIcon fontSize="small" />
    ) : (
      installByKey.get(key)?.icon
    );

  // A row that has not started yet has no entry: it is waiting.
  const [rowStates, setRows] = React.useState<Record<RowKey, RowState>>({});
  const rowOf = (key: RowKey): RowState => rowStates[key] ?? WAITING;
  const [isRunning, setIsRunning] = React.useState(false);

  const updateRow = (key: RowKey, patch: Partial<RowState>) =>
    setRows((previous) => ({
      ...previous,
      [key]: { ...(previous[key] ?? WAITING), ...patch },
    }));

  // The Python row shows only the version, not the path.
  const installPythonStep = async (): Promise<InstalledItem> => {
    const settings = await settingsServices.getSettings();
    if (
      pythonRequirement &&
      !isPythonNewEnough(settings.pythonVersion, pythonRequirement.minMinor)
    ) {
      const { availableVersions } =
        await settingsServices.checkPythonVersions();
      const target = availableVersions.find((v) =>
        isPythonNewEnough(v.version, pythonRequirement.minMinor),
      );
      if (!target) {
        throw new Error(
          `No Python 3.${pythonRequirement.minMinor} or newer is available to install.`,
        );
      }
      updateRow(PYTHON_ROW, {
        detail: `Installing Python ${target.version} for ${pythonRequirement.neededBy}...`,
      });
      const installed = toInstalledItem(
        await settingsServices.installPythonVersion(target.version),
      );
      return { version: installed.version };
    }
    if (settings.pythonPath) return { version: settings.pythonVersion };
    const installed = toInstalledItem(await settingsServices.installPython());
    return { version: installed.version };
  };

  const runStep = (key: RowKey): Promise<InstalledItem> => {
    if (key === PYTHON_ROW) return installPythonStep();
    const install = installByKey.get(key);
    if (!install) return Promise.resolve({});
    return install.run({
      detail: (detail, progress) => updateRow(key, { detail, progress }),
      warning: (warning) => updateRow(key, { warning }),
    });
  };

  const runRows = async (keys: RowKey[]) => {
    setIsRunning(true);
    onRunningChange(true);
    // eslint-disable-next-line no-restricted-syntax
    for (const key of keys) {
      updateRow(key, {
        status: 'installing',
        error: undefined,
        warning: undefined,
        detail: undefined,
        progress: undefined,
      });
      try {
        // eslint-disable-next-line no-await-in-loop
        const installed = await runStep(key);
        updateRow(key, { status: 'done', detail: undefined, ...installed });
      } catch (error) {
        updateRow(key, {
          status: 'failed',
          detail: undefined,
          error:
            error instanceof Error ? error.message : 'Installation failed.',
        });
      }
    }
    setIsRunning(false);
    onRunningChange(false);
  };

  React.useEffect(() => {
    runRows(installKeys);
  }, []);

  const renderStatus = (key: RowKey) => {
    const row = rowOf(key);
    if (row.status === 'installing') {
      return (
        <Box
          component="span"
          sx={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 0.75,
            fontSize: 12,
            color: 'primary.main',
          }}
        >
          <CircularProgress size={12} />
          Installing
        </Box>
      );
    }
    if (row.status === 'done') {
      return (
        <SettingsStatus tone="success">
          {row.version ? `v${row.version}` : 'Installed'}
        </SettingsStatus>
      );
    }
    if (row.status === 'failed') {
      return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <SettingsStatus tone="error">Failed</SettingsStatus>
          <Button
            size="small"
            variant="outlined"
            disabled={isRunning}
            onClick={() => runRows([key])}
            data-testid={`setup-retry-${key}`}
          >
            Retry
          </Button>
        </Box>
      );
    }
    return <SettingsStatus tone="neutral">Waiting</SettingsStatus>;
  };

  const renderRowDetail = (key: RowKey) => {
    const row = rowOf(key);
    if (row.status === 'installing' && row.detail) {
      return (
        <>
          <Typography variant="caption" color="text.secondary">
            {row.detail}
          </Typography>
          <LinearProgress
            variant={
              row.progress === undefined ? 'indeterminate' : 'determinate'
            }
            value={row.progress}
            sx={{ mt: 0.5 }}
          />
        </>
      );
    }
    if (row.status === 'installing') return <LinearProgress sx={{ mt: 0.5 }} />;
    if (row.status === 'failed') {
      return (
        // pip errors can run to dozens of lines; show three, full text on hover.
        <Typography
          variant="caption"
          color="error"
          title={row.error}
          sx={{
            display: '-webkit-box',
            WebkitLineClamp: 3,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
            overflowWrap: 'anywhere',
          }}
        >
          {row.error}
        </Typography>
      );
    }
    if (row.status === 'done') {
      return (
        <>
          {row.warning && (
            <Typography
              variant="caption"
              color="warning.main"
              sx={{ display: 'block' }}
            >
              {row.warning}
            </Typography>
          )}
          {row.path && (
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: 'block', overflowWrap: 'anywhere' }}
            >
              {row.path}
            </Typography>
          )}
        </>
      );
    }
    return null;
  };

  const hasFailedRow = installKeys.some(
    (key) => rowOf(key).status === 'failed',
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <Box
        sx={{
          border: '1px solid',
          borderColor: 'divider',
          borderRadius: 1,
          overflow: 'hidden',
        }}
      >
        {installKeys.map((key, index) => (
          <Box
            key={key}
            data-testid={`setup-install-row-${key}`}
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1.5,
              px: 1.75,
              py: 1.25,
              borderTop: index === 0 ? 'none' : '1px solid',
              borderColor: 'divider',
              color: 'text.secondary',
            }}
          >
            {rowIcon(key)}
            <Box sx={{ flex: 1, minWidth: 0, color: 'text.primary' }}>
              <Typography sx={{ fontSize: 13, fontWeight: 500 }}>
                {rowLabel(key)}
              </Typography>
              {renderRowDetail(key)}
            </Box>
            {renderStatus(key)}
          </Box>
        ))}
      </Box>
      {hasFailedRow && !isRunning && (
        <Typography variant="body2" color="text.secondary">
          You can also install anything that failed later from Settings.
        </Typography>
      )}
    </Box>
  );
};
