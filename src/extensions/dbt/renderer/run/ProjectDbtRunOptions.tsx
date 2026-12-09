import React from 'react';
import { toast } from 'react-toastify';
import type {
  ProjectMenuGroup,
  ProjectRunOption,
} from '../../../../extensionApi/renderer';
import { usePaletteCommands } from '../../../../extensionApi/studio/commands';
import { icons } from '../../../../extensionApi/studio/icons';
import { Icon } from '../../../../extensionApi/studio/icon';
import { projectTypeOf } from '../../../../extensionApi/studio/projectTypes';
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

const RUN_ID = 'dbt.run';
const SERVE_DOCS_ID = 'dbt.docs-serve';

interface ProjectDbtRunOptionsProps {
  project: Project;
  /** Gets the options to offer and returns what uses them. */
  children: (options: ProjectRunOption[]) => React.ReactNode;
}

// The project-level dbt commands, as options of the Run button of the top
// bar. It draws no button: the options go to `children`, and only the
// dialog a cloud run opens is rendered here. Self-contained: it reads
// settings, environment and the project's connection itself, refreshes the
// file tree through the shared query cache, and opens files through the tabs
// store. Which bottom panel surfaces a run is decided by the panels
// subscribing to the CLI / cloud-run / runner stores, not here.
export const ProjectDbtRunOptions: React.FC<ProjectDbtRunOptionsProps> = ({
  project,
  children,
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
    stopCurrentCommand: stopDbt,
    activeCommand: activeDbtCommand,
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

  type MenuEntry = {
    id: string;
    name: string;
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
  // The dbt commands the palette offers, as "dbt: <name> project".
  const dbtCommand = (name: string) => ({
    id: `dbt.project.${name.toLowerCase().replace(/\s+/g, '-')}`,
    label: `dbt: ${name} project`,
  });

  // Define all menu items with environment restrictions
  const allMenuItems: MenuEntry[] = [
    // Production DBT Commands (Available in both environments)
    {
      id: RUN_ID,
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
      id: 'dbt.test',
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
      id: 'dbt.build',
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
      id: 'dbt.compile',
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
      id: 'dbt.debug',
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
      id: 'dbt.docs-generate',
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
      // Runs until stopped: the Run button is Stop while the server is up.
      id: SERVE_DOCS_ID,
      name: 'Serve Docs',
      onClick: () => {
        if (isRunning) return;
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
      id: 'dbt.clean',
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
      id: 'dbt.deps',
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
      id: 'dbt.seed',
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

  // A dbt command, a Rosetta command and anything else in the CONSOLE panel
  // share one command runner, so `isRunningDbt` is true while any of them
  // runs. A local dbt command started here can be stopped; a cloud run or
  // somebody else's command cannot.
  const isCommandRunning = isRunningDbt || isCloudRunActive;
  const canStopDbt = isRunningDbt && activeDbtCommand !== null;

  usePaletteCommands(
    filteredMenuItems.flatMap((item) =>
      item.command ? [{ ...item.command, run: item.onClick }] : [],
    ),
    !isCommandRunning && !cloudV2Blocked,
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

  const options: ProjectRunOption[] = filteredMenuItems.map((item) => {
    const base = {
      id: item.id,
      label: item.name,
      subTitle: item.subTitle,
      icon: item.leftIcon,
      dividerBefore: item.dividerBefore,
      run: item.onClick,
    };
    if (item.id === SERVE_DOCS_ID) {
      // The docs server is its own process, apart from the command runner.
      return { ...base, isRunning, stop: () => stop(), independent: true };
    }
    return {
      ...base,
      // What a dbt project runs until the user picks something else.
      isDefault: item.id === RUN_ID,
      isRunning: isCommandRunning,
      stop: canStopDbt ? stopDbt : undefined,
      disabled: cloudV2Blocked,
      tooltip: projectTooltipTitle,
    };
  });

  return (
    <>
      {children(options)}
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

/**
 * The dbt commands in the dropdown of the project's Run button, in dbt
 * projects. Which projects those are is decided here and nowhere else.
 */
export const dbtRunGroup: ProjectMenuGroup = {
  id: 'dbt.commands',
  // After the Rosetta layers (below 0), before "Run Pipeline" (100).
  order: 0,
  when: (project) => projectTypeOf(project).capabilities.dbt,
  Component: ProjectDbtRunOptions,
};
