import React from 'react';
import { Edit, Terminal } from '@mui/icons-material';
import { toast } from 'react-toastify';
import type { Project, ProjectRunCommand } from '../../../types/backend';
import type { ProjectRunOption } from '../../../types/projectTypes';
import { useAppContext } from '../../hooks';
import { useUpdateProject } from '../../controllers';
import { projectTypeUiOf } from '../projectTypes';
import { useRunAction, type RunActionOption } from '../runActions/store';
import { shellSessions } from '../terminal/shell/shellSessions';
import {
  runProjectCommand,
  stopProjectCommand,
  useProjectShellSessions,
} from '../terminal/shell/useShellSessions';
import { EditRunCommandsModal } from './EditRunCommandsModal';

/** Id of the project's entry on the Run button of the top bar. */
export const PROJECT_RUN_ACTION_ID = 'project.run';
const EDIT_COMMANDS_ID = 'project.edit-commands';
// What a dbt project runs until the user picks something else.
const DEFAULT_OPTION_ID = 'dbt.run';

const NO_OPTIONS: ProjectRunOption[] = [];
const NO_COMMANDS: ProjectRunCommand[] = [];

type RegistrationProps = {
  project: Project;
  /** The project type's own options (dbt commands, ...). */
  typeOptions: ProjectRunOption[];
};

/**
 * Puts the project on the Run button of the top bar: the type's options
 * followed by the user's own commands, with the one picked last as what
 * the button runs. Renders only the dialog that edits the commands.
 */
const ProjectRunRegistration: React.FC<RegistrationProps> = ({
  project,
  typeOptions,
}) => {
  const { env } = useAppContext();
  const isLocal = env !== 'cloud';
  const { sessions } = useProjectShellSessions(project);
  const { mutate: updateProject, isLoading: isSaving } = useUpdateProject();
  const [isEditing, setIsEditing] = React.useState(false);

  // A command that kept running through a window reload is known only once
  // the terminal sessions are restored, whether or not their tab was opened.
  React.useEffect(() => {
    shellSessions.init().catch(() => undefined);
  }, []);

  const commands = project.runCommands ?? NO_COMMANDS;

  // The user's commands run on this machine, so the cloud environment has
  // none. Whether one is running is read from its terminal session.
  const commandOptions: ProjectRunOption[] = isLocal
    ? commands.map((command, index) => {
        const isRunning = sessions.some(
          (session) => session.runId === command.id && !session.exited,
        );
        return {
          id: command.id,
          label: command.name,
          subTitle: command.command,
          icon: <Terminal />,
          dividerBefore: index === 0 && typeOptions.length > 0,
          run: () => {
            runProjectCommand(project, command);
          },
          stop: () => {
            stopProjectCommand(project, command.id);
          },
          isRunning,
        };
      })
    : NO_OPTIONS;

  const runOptions = [...typeOptions, ...commandOptions];
  const selected =
    runOptions.find((option) => option.id === project.selectedRunOptionId) ??
    runOptions.find((option) => option.id === DEFAULT_OPTION_ID) ??
    runOptions[0];

  const menuOptions: RunActionOption[] = runOptions.map((option) => ({
    id: option.id,
    label: option.label,
    subTitle: option.subTitle,
    icon: option.icon,
    dividerBefore: option.dividerBefore,
  }));
  if (isLocal) {
    menuOptions.push({
      id: EDIT_COMMANDS_ID,
      label: 'Edit Commands…',
      subTitle: 'Add, change or remove your own run commands',
      icon: <Edit />,
      dividerBefore: runOptions.length > 0,
      selectable: false,
    });
  }

  const handleSelectOption = (optionId: string) => {
    if (optionId === EDIT_COMMANDS_ID) {
      setIsEditing(true);
      return;
    }
    if (optionId === selected?.id) return;
    // The whole project goes back: the update merges it over the stored
    // one and compares its connection with the stored connection.
    updateProject(
      { ...project, selectedRunOptionId: optionId },
      {
        onError: () => {
          toast.error('Could not remember the selected run option');
        },
      },
    );
  };

  let action: Parameters<typeof useRunAction>[0] = null;
  if (selected) {
    action = {
      id: PROJECT_RUN_ACTION_ID,
      label: selected.label,
      run: selected.run,
      stop: selected.stop,
      isRunning: selected.isRunning,
      disabled: selected.disabled,
      tooltip: selected.tooltip || selected.subTitle,
      options: menuOptions,
      selectedOptionId: selected.id,
      onSelectOption: handleSelectOption,
    };
  } else if (isLocal) {
    // Nothing to run yet (a project type without commands of its own): the
    // button is the way in to adding the first command.
    action = {
      id: PROJECT_RUN_ACTION_ID,
      label: 'Add Run Command',
      run: () => setIsEditing(true),
      tooltip: 'Add a command to run from here, like "python main.py"',
    };
  }
  useRunAction(action);

  if (!isEditing) return null;
  return (
    <EditRunCommandsModal
      isOpen
      onClose={() => setIsEditing(false)}
      commands={commands}
      projectPath={project.path}
      isSaving={isSaving}
      onSave={(runCommands) => {
        updateProject(
          { ...project, runCommands },
          {
            onSuccess: () => setIsEditing(false),
            onError: () => {
              toast.error('Could not save the run commands');
            },
          },
        );
      }}
    />
  );
};

/**
 * The project's entry on the Run button of the top bar. Rendered by the
 * project screen for every project type.
 */
export const ProjectRunActions: React.FC<{ project: Project }> = ({
  project,
}) => {
  const { RunOptions } = projectTypeUiOf(project);
  if (!RunOptions) {
    return (
      <ProjectRunRegistration project={project} typeOptions={NO_OPTIONS} />
    );
  }
  return (
    <RunOptions project={project}>
      {(typeOptions) => (
        <ProjectRunRegistration project={project} typeOptions={typeOptions} />
      )}
    </RunOptions>
  );
};
