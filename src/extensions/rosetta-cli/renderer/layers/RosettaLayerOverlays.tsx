import React from 'react';
import { useRefreshProjectFiles } from '../../../../extensionApi/studio/refreshProjectFiles';
import { projectTypeOf } from '../../../../extensionApi/studio/projectTypes';
import { path } from '../../../../extensionApi/studio/path';
import { CommandType } from '../../../../extensionApi/studio/types';
import type { Command, Project } from '../../../../extensionApi/studio/types';
import { IncrementalModal } from './incrementalModal';
import { layerStore } from './layerStore';
import { RawLayerModal } from './rawLayerModal';
import { StagingModal } from './stagingModal';
import useRosettaDBT from './useRosettaDBT';

// The `-i "<file>"` arguments of the files picked in a layer dialog.
const inputFileArguments = (selectedFiles: string[]): string =>
  selectedFiles.reduce((command, file) => `${command}-i "${file}" `, '');

const LayerDialogs: React.FC<{ project: Project }> = ({ project }) => {
  const refreshProjectFiles = useRefreshProjectFiles();
  const { openLayer } = React.useSyncExternalStore(
    layerStore.subscribe,
    layerStore.getState,
  );
  const { fn: rosettaDbt, isRunning } = useRosettaDBT(async () => {
    // Rosetta writes the generated layer a moment after the CLI returns.
    await new Promise((resolve) => {
      setTimeout(resolve, 2000);
    });
    await refreshProjectFiles();
  });

  // The run menu is disabled while a layer is being generated.
  React.useEffect(() => {
    layerStore.setRunning(isRunning);
    return () => layerStore.setRunning(false);
  }, [isRunning]);
  // Nothing stays open for the next project.
  React.useEffect(() => () => layerStore.close(), [project.id]);

  const [stagingPath, setStagingPath] = React.useState('');
  const [rawPath, setRawPath] = React.useState('');
  const [incrementalPath, setIncrementalPath] = React.useState('');

  React.useEffect(() => {
    setRawPath(project.rawLayerDir || path.join(project.path, 'models', 'raw'));
    setStagingPath(
      project.stagingDir || path.join(project.path, 'models', 'staging'),
    );
    setIncrementalPath(
      project.incrementalDir || path.join(project.path, 'models', 'enhanced'),
    );
  }, [project.path]);

  if (!project?.path) return null;

  return (
    <>
      {openLayer === 'raw' && (
        <RawLayerModal
          isOpen
          onClose={layerStore.close}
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
              layerStore.close();
            }
          }}
        />
      )}
      {openLayer === 'staging' && (
        <StagingModal
          isOpen
          onClose={layerStore.close}
          path={stagingPath}
          project={project}
          processCallback={async (updatedPath, selectedFiles) => {
            const args = new Map([['-o', updatedPath]]);
            if (selectedFiles.length > 0) {
              args.set(' ', inputFileArguments(selectedFiles));
            }
            try {
              await rosettaDbt(project, {
                command: 'staging',
                commandType: CommandType.DBTNext,
                arguments: args,
              } as Command);
            } finally {
              layerStore.close();
            }
          }}
        />
      )}
      {openLayer === 'incremental' && (
        <IncrementalModal
          isOpen
          onClose={layerStore.close}
          path={incrementalPath}
          project={project}
          processCallback={async (updatedPath, selectedFiles) => {
            const args = new Map([['-o', updatedPath]]);
            if (selectedFiles.length > 0) {
              args.set(' ', inputFileArguments(selectedFiles));
            }
            try {
              await rosettaDbt(project, {
                commandType: CommandType.DBTNext,
                command: 'incremental',
                arguments: args,
              } as Command);
            } finally {
              layerStore.close();
            }
          }}
        />
      )}
    </>
  );
};

/**
 * The Rosetta layer dialogs, mounted while the project screen is open. Only
 * in projects with dbt: Rosetta generates dbt models.
 */
export const RosettaLayerOverlays: React.FC<{ project: Project }> = ({
  project,
}) =>
  projectTypeOf(project).capabilities.dbt ? (
    <LayerDialogs project={project} />
  ) : null;
