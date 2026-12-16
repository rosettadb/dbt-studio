import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, Tooltip, Typography, Divider } from '@mui/material';
import PendingActionsIcon from '@mui/icons-material/PendingActions';
import {
  useGetSelectedProject,
  useGetSettingsWithDatabaseInfo,
} from '../../controllers';
import { useGetRepoInfo } from '../../controllers/git.controller';
import { useTaskManager } from '../../context';
import { useAppContext } from '../../hooks';
import { Icon } from '../icon';
import { icons } from '../../../../assets';
import { PythonMonoIcon } from '../icon/PythonMonoIcon';
import { statusBarItems } from '../../../extensionHost/renderer/contributions.renderer';
import { useRegistry } from '../../../extensionHost/renderer/registry.renderer';

/** Font size of everything in the status bar; icons use it as their size. */
export const STATUS_BAR_FONT_SIZE = 12;
const FS = STATUS_BAR_FONT_SIZE;

const VALUE_CLASS = 'status-bar-value';

/**
 * One "label: value" entry at the right end of the status bar. Entries draw
 * the separator between them themselves, so one that renders nothing leaves
 * no stray line.
 */
export const StatusBarValue: React.FC<{
  icon?: React.ReactNode;
  label: string;
  value: string;
  tooltip?: string;
}> = ({ icon, label, value, tooltip }) => (
  <Tooltip title={tooltip ?? label} placement="top">
    <Box
      className={VALUE_CLASS}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 0.5,
        px: 1,
        cursor: 'default',
        '&:hover': { bgcolor: 'action.hover' },
        borderRadius: 0.5,
        position: 'relative',
        // The same line and spacing as `Sep` between two entries.
        [`.${VALUE_CLASS} + &`]: { ml: '7px' },
        [`.${VALUE_CLASS} + &::before`]: {
          content: '""',
          position: 'absolute',
          left: '-5px',
          top: '50%',
          width: '1px',
          height: '12px',
          transform: 'translateY(-50%)',
          bgcolor: 'divider',
        },
      }}
    >
      {icon && (
        <Box sx={{ display: 'flex', alignItems: 'center', opacity: 0.7 }}>
          {icon}
        </Box>
      )}
      <Typography variant="caption" sx={{ fontSize: FS, lineHeight: 1 }}>
        {label}:&nbsp;
        <Box component="span" sx={{ opacity: 0.85, fontWeight: 500 }}>
          {value}
        </Box>
      </Typography>
    </Box>
  </Tooltip>
);

const Sep: React.FC = () => (
  <Divider orientation="vertical" flexItem sx={{ mx: 0.25, my: 0.75 }} />
);

const PythonStatus: React.FC = () => {
  const { data: settings } = useGetSettingsWithDatabaseInfo();
  return (
    <StatusBarValue
      icon={<PythonMonoIcon sx={{ fontSize: FS }} />}
      label="Python"
      value={settings?.pythonVersion || '—'}
      tooltip="Python version"
    />
  );
};

const DuckDbStatus: React.FC = () => {
  const { data: settings } = useGetSettingsWithDatabaseInfo();
  return (
    <StatusBarValue
      icon={
        <Icon
          src={icons.duckdb}
          width={FS}
          height={FS}
          style={{ display: 'flex' }}
        />
      }
      label="DuckDB"
      value={settings?.duckdbVersion || '—'}
      tooltip="DuckDB node-api version"
    />
  );
};

const FlowfileStatus: React.FC = () => {
  const { data: settings } = useGetSettingsWithDatabaseInfo();
  const flowfileVersion = settings?.flowfileVersion;
  if (!flowfileVersion || flowfileVersion === '—') return null;
  return (
    <StatusBarValue
      label="Flowfile"
      value={flowfileVersion}
      tooltip="Flowfile version"
    />
  );
};

// Studio's own entries. dbt (100) and the Rosetta CLI (400) add theirs from
// their extensions.
statusBarItems.add({ id: 'python', order: 200, Component: PythonStatus });
statusBarItems.add({ id: 'duckdb', order: 300, Component: DuckDbStatus });
statusBarItems.add({ id: 'flowfile', order: 500, Component: FlowfileStatus });

export const StatusBar: React.FC = () => {
  const navigate = useNavigate();
  // In the AI workspace the bar sits under a soft, borderless layout: a
  // hairline instead of the thick divider.
  const { isAiWorkspace = false } = useAppContext();
  const { data: project } = useGetSelectedProject();
  const { data: repoInfo } = useGetRepoInfo(project?.path ?? '', {
    enabled: !!project?.path,
  });
  const { tasks } = useTaskManager();
  const activeTaskCount = tasks.filter(
    (task) => task.status === 'running' || task.status === 'pending',
  ).length;

  const rightItems = useRegistry(statusBarItems);

  const appVersion = window.electron?.app?.version ?? '—';
  const currentBranch = repoInfo?.currentBranch;

  return (
    <Box
      sx={{
        height: 24,
        display: 'flex',
        alignItems: 'center',
        px: 1,
        bgcolor: 'background.paper',
        ...(isAiWorkspace
          ? {
              borderTop: '1px solid',
              borderColor: (theme) =>
                theme.palette.mode === 'dark'
                  ? 'rgba(255, 255, 255, 0.06)'
                  : 'rgba(16, 24, 40, 0.06)',
            }
          : { borderTop: '2px solid', borderColor: 'divider' }),
        flexShrink: 0,
        overflow: 'hidden',
        gap: 0.25,
      }}
    >
      {/* Left — version */}
      <Tooltip title="Application version" placement="top">
        <Typography
          variant="caption"
          sx={{
            fontSize: FS,
            lineHeight: 1,
            px: 1,
            fontWeight: 500,
            cursor: 'default',
            '&:hover': { bgcolor: 'action.hover' },
            borderRadius: 0.5,
          }}
        >
          v{appVersion}
        </Typography>
      </Tooltip>

      {/* Git branch */}
      {currentBranch && (
        <>
          <Sep />
          <Tooltip title="Current git branch" placement="top">
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 0.5,
                px: 1,
                cursor: 'default',
                '&:hover': { bgcolor: 'action.hover' },
                borderRadius: 0.5,
              }}
            >
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  opacity: 0.75,
                  mt: '-12px',
                }}
              >
                <Icon src={icons.gitBranch} width={11} height={11} />
              </Box>
              <Typography
                variant="caption"
                sx={{ fontSize: FS, lineHeight: 1 }}
              >
                {currentBranch}
              </Typography>
            </Box>
          </Tooltip>
        </>
      )}

      <Box sx={{ flex: 1 }} />

      {activeTaskCount > 0 && (
        <>
          <Tooltip
            title={`${activeTaskCount} background task${activeTaskCount === 1 ? '' : 's'} running — click to view`}
            placement="top"
          >
            <Box
              onClick={() => navigate('/app/settings/task-manager')}
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 0.5,
                px: 1,
                cursor: 'pointer',
                '&:hover': { bgcolor: 'action.hover' },
                borderRadius: 0.5,
              }}
            >
              <PendingActionsIcon
                sx={{ fontSize: FS, color: 'primary.main' }}
              />
              <Typography
                variant="caption"
                sx={{ fontSize: FS, lineHeight: 1, fontWeight: 600 }}
              >
                {activeTaskCount}
              </Typography>
            </Box>
          </Tooltip>
          <Sep />
        </>
      )}

      {/* Right: Studio's own entries and those of extensions, in order. */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25 }}>
        {rightItems.map((item) => (
          <item.Component key={item.id} />
        ))}
      </Box>
    </Box>
  );
};
