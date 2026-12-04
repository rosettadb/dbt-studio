import React from 'react';
import { PlayCircleOutline, StopCircleOutlined } from '@mui/icons-material';
import { toast } from 'react-toastify';
import {
  useProjectMenuItems,
  type ProjectMenuItem,
} from '../../../../extensionApi/renderer';
import { SplitButton } from '../../../../extensionApi/studio/splitButton';
import { usePaletteCommands } from '../../../../extensionApi/studio/commands';
import { icons } from '../../../../extensionApi/studio/icons';
import { Icon } from '../../../../extensionApi/studio/icon';
import type {
  DbtCommandType,
  Project,
} from '../../../../extensionApi/studio/types';
import { useAppContext } from '../../../../extensionApi/studio/hooks';
import { useProcess } from '../../../../extensionApi/studio/cli';
import { useRefreshProjectFiles } from '../../../../extensionApi/studio/refreshProjectFiles';
import {
  useGetConnectionById,
  useGetSettings,
} from '../../../../extensionApi/studio/controllers';
import { useCloudActionStatus } from '../../../../extensionApi/studio/cloudRunController';
import { isTerminalActionStatus } from '../../../../extensionApi/studio/cloudAction';
import { PushToCloudModal } from '../../../../extensionApi/studio/modals';
import useDbt from './useDbt';

// Reports whether a contributed entry is busy. One per entry, so each
// entry's hook runs in a component of its own.
const BusyProbe: React.FC<{
  item: ProjectMenuItem & { useIsBusy: () => boolean };
  onChange: (id: string, isBusy: boolean) => void;
}> = ({ item, onChange }) => {
  const isBusy = item.useIsBusy();
  React.useEffect(() => {
    onChange(item.id, isBusy);
    return () => onChange(item.id, false);
  }, [item.id, isBusy, onChange]);
  return null;
};

interface ProjectDbtSplitButtonProps {
  project: Project;
}

// Project-level dbt actions, plus the entries extensions add to this menu
// (the Rosetta CLI extension adds the layer generation, the Pipelines
// extension "Run Pipeline"). Self-contained: it reads
// settings, environment and the project's connection itself, refreshes the
// file tree through the shared query cache, and opens files through the tabs
// store. Which bottom panel surfaces a run is decided by the panels
// subscribing to the CLI / cloud-run / runner stores, not here.
export const ProjectDbtSplitButton: React.FC<ProjectDbtSplitButtonProps> = ({
  project,
}) => {
  const { data: settings } = useGetSettings();
  const { env: environment } = useAppContext();
  const { data: connection } = useGetConnectionById(project.connectionId);
  const refreshProjectFiles = useRefreshProjectFiles();

  const dbtPath = settings?.dbtPath;
  const isDbtConfigured = Boolean(dbtPath);

  const [runInCloudModal, setRunInCloudModal] =
    React.useState<DbtCommandType>();

  const {
    run: dbtRun,
    test: dbtTest,
    compileProject: dbtCompileProject,
    build: dbtBuild,
    clean: dbtClean,
    debug: dbtDebug,
    docsGenerate: dbtDocsGenerate,
    deps: dbtDeps,
    seed: dbtSeed,
    isRunning: isRunningDbt,
  } = useDbt(refreshProjectFiles, (command) => {
    setRunInCloudModal(command);
  });
  const { start, stop, isRunning } = useProcess();
  const isDbtV2 = !!settings?.dbtVersion?.startsWith('2.');
  const cloudV2Blocked = environment === 'cloud' && isDbtV2;

  const lastCloudActionId =
    environment === 'cloud' ? (project.lastCloudActionId ?? null) : null;
  const { data: cloudActionStatus } = useCloudActionStatus(lastCloudActionId);
  const isCloudRunActive =
    !!lastCloudActionId &&
    !!cloudActionStatus?.status &&
    !isTerminalActionStatus(cloudActionStatus.status);
  // Entries extensions added to this menu (for example "Run Pipeline").
  const contributedItems = useProjectMenuItems();
  // Which of them are busy with something they started.
  const [busyItems, setBusyItems] = React.useState<Record<string, boolean>>({});
  const reportBusy = React.useCallback((id: string, isBusy: boolean) => {
    setBusyItems((previous) =>
      (previous[id] ?? false) === isBusy
        ? previous
        : { ...previous, [id]: isBusy },
    );
  }, []);
  const isContributedBusy = Object.values(busyItems).some(Boolean);

  type MenuEntry = {
    name: string | React.ReactNode;
    onClick: () => void;
    leftIcon: React.ReactNode;
    subTitle: string;
    localOnly: boolean;
    cloudOnly?: boolean;
    dividerBefore?: boolean;
    hidden?: boolean;
    // How the command palette offers the entry, when it does.
    command?: { id: string; label: string };
  };
  const toMenuEntry = (item: ProjectMenuItem): MenuEntry => ({
    name: item.name,
    onClick: () => item.onSelect({ project, settings }),
    leftIcon: <item.icon />,
    subTitle: item.subTitle,
    localOnly: item.localOnly ?? false,
    cloudOnly: item.cloudOnly,
    dividerBefore: item.dividerBefore,
    command: item.command,
  });
  // The dbt commands the palette offers, as "dbt: <name> project".
  const dbtCommand = (name: string) => ({
    id: `dbt.project.${name.toLowerCase().replace(/\s+/g, '-')}`,
    label: `dbt: ${name} project`,
  });

  // Define all menu items with environment restrictions
  const allMenuItems: MenuEntry[] = [
    // Entries placed before the dbt commands (the Rosetta layers)
    ...contributedItems
      .filter((item) => (item.order ?? 0) < 0)
      .map(toMenuEntry),
    // Production DBT Commands (Available in both environments)
    {
      name: 'Run',
      command: dbtCommand('Run'),
      onClick: () => {
        if (!isDbtConfigured) {
          toast.info('Please configure dbt path in settings');
          return;
        }
        dbtRun(project);
      },
      leftIcon: <Icon src={icons.dbtTm} width={16} height={16} />,
      subTitle: 'Run the dbt project',
      localOnly: false,
    },
    {
      name: 'Test',
      command: dbtCommand('Test'),
      onClick: () => {
        if (!isDbtConfigured) {
          toast.info('Please configure dbt path in settings');
          return;
        }
        dbtTest(project);
      },
      leftIcon: <Icon src={icons.dbtTm} width={16} height={16} />,
      subTitle: 'Run the dbt test',
      localOnly: false,
    },
    {
      name: 'Build',
      command: dbtCommand('Build'),
      onClick: () => {
        if (!isDbtConfigured) {
          toast.info('Please configure dbt path in settings');
          return;
        }
        dbtBuild(project);
      },
      leftIcon: <Icon src={icons.dbtTm} width={16} height={16} />,
      subTitle: 'Build the dbt project',
      localOnly: false,
    },
    {
      name: 'Compile',
      command: dbtCommand('Compile'),
      onClick: () => {
        if (!isDbtConfigured) {
          toast.info('Please configure dbt path in settings');
          return;
        }
        dbtCompileProject(project);
      },
      leftIcon: <Icon src={icons.dbtTm} width={16} height={16} />,
      subTitle: 'Compile the dbt project',
      localOnly: false,
    },
    {
      name: 'Debug',
      command: dbtCommand('Debug'),
      onClick: () => {
        if (!isDbtConfigured) {
          toast.info('Please configure dbt path in settings');
          return;
        }
        dbtDebug(project);
      },
      leftIcon: <Icon src={icons.dbtTm} width={16} height={16} />,
      subTitle: 'Debug dbt connections and project',
      localOnly: true, // Debug is for local development
    },
    {
      name: 'Generate Docs',
      command: dbtCommand('Generate Docs'),
      onClick: () => {
        if (!isDbtConfigured) {
          toast.info('Please configure dbt path in settings');
          return;
        }
        dbtDocsGenerate(project);
      },
      leftIcon: <Icon src={icons.dbtTm} width={16} height={16} />,
      subTitle: 'Generate documentation for the project',
      localOnly: true, // Docs generation is typically local
      hidden: isDbtV2, // dbt Core v2 does not support docs generation
    },
    {
      name: (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
          }}
        >
          <span>Serve Docs</span>
          {isRunning ? <StopCircleOutlined /> : <PlayCircleOutline />}
        </div>
      ),
      onClick: () => {
        if (isRunning) {
          stop();
          return;
        }
        start(
          `cd "${project.path}" && "${dbtPath}" docs serve`,
          connection?.connection?.name ?? '',
        );
      },
      leftIcon: <Icon src={icons.dbtTm} width={16} height={16} />,
      subTitle: 'Serve the documentation website',
      localOnly: true, // Serve docs is local development only
      hidden: isDbtV2, // dbt Core v2 does not support docs generation/serving
    },
    {
      name: 'Clean',
      onClick: () => {
        if (!isDbtConfigured) {
          toast.info('Please configure dbt path in settings');
          return;
        }
        dbtClean(project);
      },
      leftIcon: <Icon src={icons.dbtTm} width={16} height={16} />,
      subTitle: 'Clean the dbt project',
      localOnly: false,
    },
    {
      name: 'Deps',
      command: dbtCommand('Deps'),
      onClick: () => {
        if (!isDbtConfigured) {
          toast.info('Please configure dbt path in settings');
          return;
        }
        dbtDeps(project);
      },
      leftIcon: <Icon src={icons.dbtTm} width={16} height={16} />,
      subTitle: 'Install dbt dependencies',
      localOnly: false,
    },
    {
      name: 'Seed',
      command: dbtCommand('Seed'),
      onClick: () => {
        if (!isDbtConfigured) {
          toast.info('Please configure dbt path in settings');
          return;
        }
        dbtSeed(project);
      },
      leftIcon: <Icon src={icons.dbtTm} width={16} height={16} />,
      subTitle: 'Seed the dbt project',
      localOnly: false,
    },
    ...contributedItems
      .filter((item) => (item.order ?? 0) >= 0)
      .map(toMenuEntry),
  ];

  // Filter menu items based on environment
  // In cloud mode: hide the entries that only work on this machine
  // In local mode: show all items
  const filteredMenuItems = allMenuItems.filter((item) => {
    if (item.hidden) {
      return false;
    }
    if (environment === 'cloud') {
      return !item.localOnly;
    }
    return !item.cloudOnly;
  });

  usePaletteCommands(
    filteredMenuItems.flatMap((item) =>
      item.command ? [{ ...item.command, run: item.onClick }] : [],
    ),
    !isRunningDbt && !isContributedBusy && !isCloudRunActive && !cloudV2Blocked,
  );

  let projectTooltipTitle = '';
  if (cloudV2Blocked) {
    projectTooltipTitle =
      'dbt Core v2 is in alpha and not yet supported for cloud runs. Support will be added after the first official v2 release.';
  } else if (isCloudRunActive) {
    projectTooltipTitle = 'A cloud run is already in progress';
  } else if (!isDbtConfigured) {
    projectTooltipTitle = 'Please configure dbt path in settings';
  }

  return (
    <>
      <SplitButton
        title="Project"
        tooltipTitle={projectTooltipTitle}
        disabled={
          isRunningDbt ||
          isContributedBusy ||
          isCloudRunActive ||
          cloudV2Blocked
        }
        isLoading={isRunningDbt || isContributedBusy || isCloudRunActive}
        leftIcon={<PlayCircleOutline />}
        height={24}
        menuItems={filteredMenuItems.map((item) => {
          /* eslint-disable @typescript-eslint/no-unused-vars */
          const {
            localOnly: _l,
            cloudOnly: _c,
            hidden: _h,
            command: _p,
            ...menuItem
          } = item;
          /* eslint-enable @typescript-eslint/no-unused-vars */
          // dividerBefore is kept — SplitButton supports it
          return menuItem;
        })}
      />
      {contributedItems.map((item) =>
        item.useIsBusy ? (
          <BusyProbe
            key={item.id}
            item={item as ProjectMenuItem & { useIsBusy: () => boolean }}
            onChange={reportBusy}
          />
        ) : null,
      )}
      {runInCloudModal && (
        <PushToCloudModal
          isOpen={!!runInCloudModal}
          onClose={() => setRunInCloudModal(undefined)}
          project={project}
          command={runInCloudModal}
        />
      )}
    </>
  );
};
