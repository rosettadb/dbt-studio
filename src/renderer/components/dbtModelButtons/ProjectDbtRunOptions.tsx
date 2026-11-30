import React from 'react';
import { toast } from 'react-toastify';
import { usePaletteCommands } from '../commandPalette/commands';
import { icons } from '../../../../assets';
import { Icon } from '../icon';
import {
  Command,
  CommandType,
  DbtCommandType,
  Project,
} from '../../../types/backend';
import type { ProjectRunOption } from '../../../types/projectTypes';
import { useAppContext, useDbt, useProcess, useRosettaDBT } from '../../hooks';
import { useRefreshProjectFiles } from '../../hooks/useRefreshProjectFiles';
import {
  useCloudActionStatus,
  useGetConnectionById,
  useGetSettings,
} from '../../controllers';
import { isTerminalActionStatus } from '../../../types/cloudAction';
import {
  StagingModal,
  IncrementalModal,
  RawLayerModal,
  PushToCloudModal,
} from '../modals';
import { path } from '../../lib/path';
import { projectMenuItems } from '../../../extensionHost/renderer/contributions.renderer';
import { useRegistry } from '../../../extensionHost/renderer/registry.renderer';

const SERVE_DOCS_ID = 'dbt.docs-serve';

interface ProjectDbtRunOptionsProps {
  project: Project;
  /** Gets the options to offer and returns what uses them. */
  children: (options: ProjectRunOption[]) => React.ReactNode;
}

const rosettaIcon = (
  <img
    src={icons.rosetta}
    alt="Rosetta"
    width={16}
    height={16}
    style={{ display: 'inline-block', objectFit: 'contain' }}
  />
);

// Project-level dbt / Rosetta run options, plus the entries extensions add
// to the project's Run menu. It draws no button: the options go to
// `children` (the top bar's Run button), and only the dialogs some options
// open are rendered here. Self-contained: it reads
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

  const rosettaPath = settings?.rosettaPath;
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
  const { fn: rosettaDbt, isRunning: isRunningRosettaDbt } = useRosettaDBT(
    async () => {
      // Rosetta writes the generated layer a moment after the CLI returns.
      await new Promise((resolve) => {
        setTimeout(resolve, 2000);
      });
      await refreshProjectFiles();
    },
  );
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
  const [stagingPath, setStagingPath] = React.useState('');
  const [rawPath, setRawPath] = React.useState('');
  const [incrementalPath, setIncrementalPath] = React.useState('');
  const [stagingModal, setStagingModal] = React.useState(false);
  const [openRawLayerModal, setOpenRawLayerModal] = React.useState(false);
  const [incrementalModal, setIncrementalModal] = React.useState(false);
  // Entries extensions added to this menu (for example "Run Pipeline").
  const contributedItems = useRegistry(projectMenuItems);

  React.useEffect(() => {
    setRawPath(project.rawLayerDir || path.join(project.path, 'models', 'raw'));
    setStagingPath(
      project.stagingDir || path.join(project.path, 'models', 'staging'),
    );
    setIncrementalPath(
      project.incrementalDir || path.join(project.path, 'models', 'enhanced'),
    );
  }, [project.path]);

  // Define all menu items with environment restrictions
  const allMenuItems: {
    id: string;
    name: string;
    onClick: () => void;
    leftIcon: React.ReactNode;
    subTitle: string;
    localOnly: boolean;
    cloudOnly?: boolean;
    dividerBefore?: boolean;
    hidden?: boolean;
  }[] = [
    // Rosetta Layer Generation Commands (Local Only)
    {
      id: 'rosetta.raw-layer',
      name: 'Raw Layer',
      onClick: () => {
        if (!rosettaPath) {
          toast.info('Please configure RosettaDB path in settings');
          return;
        }
        setOpenRawLayerModal(true);
      },
      leftIcon: rosettaIcon,
      subTitle: 'Generate dbt Raw Layer',
      localOnly: true,
    },
    {
      id: 'rosetta.staging-layer',
      name: 'Staging Layer',
      onClick: () => {
        if (!rosettaPath) {
          toast.info('Please configure RosettaDB path in settings');
          return;
        }
        setStagingModal(true);
      },
      leftIcon: rosettaIcon,
      subTitle: 'Generate dbt Staging Layer (runs extract first)',
      localOnly: true,
    },
    {
      id: 'rosetta.incremental-layer',
      name: 'Incremental/Enhanced Layer',
      onClick: () => {
        if (!rosettaPath) {
          toast.info('Please configure RosettaDB path in settings');
          return;
        }
        setIncrementalModal(true);
      },
      leftIcon: rosettaIcon,
      subTitle: 'Generate dbt Incremental Layer',
      localOnly: true,
    },
    // Production DBT Commands (Available in both environments)
    {
      id: 'dbt.run',
      name: 'Run',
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
    ...contributedItems.map((item) => ({
      id: item.id,
      name: item.name,
      onClick: () => item.onSelect({ project, settings }),
      leftIcon: <item.icon />,
      subTitle: item.subTitle,
      localOnly: item.localOnly ?? false,
      cloudOnly: item.cloudOnly,
      dividerBefore: item.dividerBefore,
    })),
  ];

  // Filter menu items based on environment
  // In cloud mode: hide Rosetta layer generation and local development tools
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
    filteredMenuItems
      .filter((item) =>
        [
          'Run',
          'Test',
          'Build',
          'Compile',
          'Debug',
          'Generate Docs',
          'Deps',
          'Seed',
          'Raw Layer',
          'Staging Layer',
          'Incremental/Enhanced Layer',
        ].includes(item.name),
      )
      .map((item) => {
        const isRosettaLayer =
          item.name === 'Raw Layer' ||
          item.name === 'Staging Layer' ||
          item.name === 'Incremental/Enhanced Layer';
        return {
          id: isRosettaLayer
            ? `rosetta.layer.${item.name.toLowerCase().replace(/[^a-z]+/g, '-')}`
            : `dbt.project.${item.name.toLowerCase().replace(/\s+/g, '-')}`,
          label: isRosettaLayer
            ? `Rosetta: Generate ${item.name}`
            : `dbt: ${item.name} project`,
          run: item.onClick,
        };
      }),
    !isRunningDbt &&
      !isRunningRosettaDbt &&
      !isCloudRunActive &&
      !cloudV2Blocked,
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

  // dbt and Rosetta commands share one command runner, so while any of
  // them runs none of the others can start. A local dbt command started
  // here can be stopped; a cloud run or a Rosetta command cannot.
  const isCommandRunning =
    isRunningDbt || isRunningRosettaDbt || isCloudRunActive;
  const canStopDbt = isRunningDbt && activeDbtCommand !== null;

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
      return { ...base, isRunning, stop: () => stop() };
    }
    return {
      ...base,
      isRunning: isCommandRunning,
      stop: canStopDbt ? stopDbt : undefined,
      disabled: cloudV2Blocked,
      tooltip: projectTooltipTitle,
    };
  });

  return (
    <>
      {children(options)}
      {openRawLayerModal && project?.path && (
        <RawLayerModal
          isOpen={openRawLayerModal}
          onClose={() => setOpenRawLayerModal(false)}
          path={rawPath}
          project={project}
          processCallback={async (updatedPath) => {
            try {
              await rosettaDbt(project, {
                command: 'extract',
                commandType: CommandType.DBTNext,
                arguments: new Map([['-o', updatedPath]]),
              } as Command);
            } finally {
              setOpenRawLayerModal(false);
            }
          }}
        />
      )}
      {stagingModal && project?.path && (
        <StagingModal
          isOpen={stagingModal}
          onClose={() => setStagingModal(false)}
          path={stagingPath}
          project={project}
          processCallback={async (updatedPath, selectedFiles) => {
            const args = new Map([['-o', updatedPath]]);
            if (selectedFiles.length > 0) {
              let command = '';
              selectedFiles.forEach((file) => {
                command += `-i "${file}" `;
              });
              args.set(' ', command);
            }
            try {
              await rosettaDbt(project, {
                command: 'staging',
                commandType: CommandType.DBTNext,
                arguments: args,
              } as Command);
            } finally {
              setStagingModal(false);
            }
          }}
        />
      )}
      {incrementalModal && project?.path && (
        <IncrementalModal
          isOpen={incrementalModal}
          onClose={() => setIncrementalModal(false)}
          path={incrementalPath}
          project={project}
          processCallback={async (updatedPath, selectedFiles) => {
            const args = new Map([['-o', updatedPath]]);
            if (selectedFiles.length > 0) {
              let command = '';
              selectedFiles.forEach((file) => {
                command += `-i "${file}" `;
              });
              args.set(' ', command);
            }
            try {
              await rosettaDbt(project, {
                commandType: CommandType.DBTNext,
                command: 'incremental',
                arguments: args,
              } as Command);
            } finally {
              setIncrementalModal(false);
            }
          }}
        />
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
