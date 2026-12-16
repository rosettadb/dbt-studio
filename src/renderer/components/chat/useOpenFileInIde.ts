import React from 'react';
import { toast } from 'react-toastify';
import { useTabs } from '../../context/TabsProvider';
import { useGetSelectedProject } from '../../controllers';
import { useOpenInIde } from './useOpenInIde';

/**
 * Goes from the full-window chat to a file of the conversation's project
 * in the project screen: `open(path)` opens the file as a tab and leaves
 * the AI workspace for the project screen. The project screen shows the
 * project that is selected in Studio, so a file of another project has no
 * screen to land on: its tab is opened and the user is told why the screen
 * does not change.
 *
 * `projectPath` is the folder of the conversation's project.
 */
export const useOpenFileInIde = (
  projectPath: string | undefined,
): ((path: string) => void) => {
  const openInIde = useOpenInIde();
  const { openFile } = useTabs();
  const { data: project } = useGetSelectedProject();
  const selectedPath = project?.path;
  return React.useCallback(
    (path: string) => {
      openFile(path);
      if (projectPath && projectPath === selectedPath) {
        openInIde('/app/dbt-project');
      } else {
        toast.info(
          'This file belongs to a project that is not selected in the IDE. Select the project to open it there.',
        );
      }
    },
    [openFile, openInIde, projectPath, selectedPath],
  );
};
