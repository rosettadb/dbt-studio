import React from 'react';
import { Edit, Terminal } from '@mui/icons-material';
import { toast } from 'react-toastify';
import type { Project, ProjectRunCommand } from '../../../types/backend';
import type { ProjectRunOption } from '../../../types/projectTypes';
import type {
  ProjectMenuGroup,
  ProjectMenuItem,
} from '../../../extensionApi/renderer';
import {
  useProjectMenuGroups,
  useProjectMenuItems,
} from '../../../extensionHost/renderer/contributions.renderer';
import { useAppContext } from '../../hooks';
import { useGetSettings, useUpdateProject } from '../../controllers';
import {
  usePaletteCommands,
  type RegisteredCommand,
} from '../commandPalette/commands';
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

const NO_OPTIONS: ProjectRunOption[] = [];
const NO_COMMANDS: ProjectRunCommand[] = [];
const NO_GROUP_OPTIONS: Record<string, ProjectRunOption[]> = {};

type RegistrationProps = {
  project: Project;
  /** What extensions added for this project (dbt commands, ...), in order. */
  contributedOptions: ProjectRunOption[];
  /** Those of them the command palette offers too. */
  paletteCommands: RegisteredCommand[];
};

/**
 * Puts the project on the Run button of the top bar: what extensions added
 * followed by the user's own commands, with the one picked last as what
 * the button runs. Renders only the dialog that edits the commands.
 */
const ProjectRunRegistration: React.FC<RegistrationProps> = ({
  project,
  contributedOptions,
  paletteCommands,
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

  // While one contributed option runs the others wait for it: the Run
  // button shows progress instead of starting something on top. An
  // `independent` option stays out of this, both ways.
  const isBlocked = contributedOptions.some(
    (option) => !option.independent && option.isRunning,
  );
  const typeOptions = contributedOptions.map((option) =>
    isBlocked && !option.independent && !option.isRunning
      ? { ...option, isRunning: true, stop: undefined }
      : option,
  );
  usePaletteCommands(paletteCommands, !isBlocked);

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
    runOptions.find((option) => option.isDefault) ??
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
    // Nothing to run yet (no extension added anything for this project):
    // the button is the way in to adding the first command.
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

type GroupOptionsProps = {
  project: Project;
  groups: ReadonlyArray<ProjectMenuGroup>;
  /** The options of the groups mounted so far, by group id. */
  collected: Record<string, ProjectRunOption[]>;
  children: (
    optionsByGroup: Record<string, ProjectRunOption[]>,
  ) => React.ReactNode;
};

/**
 * Mounts the groups one inside the other and hands the options of all of
 * them to `children`. Each group component keeps its own state and dialogs.
 */
const GroupOptions: React.FC<GroupOptionsProps> = ({
  project,
  groups,
  collected,
  children,
}) => {
  const [group, ...rest] = groups;
  if (!group) return <>{children(collected)}</>;
  return (
    <group.Component key={group.id} project={project}>
      {(options) => (
        <GroupOptions
          project={project}
          groups={rest}
          collected={{ ...collected, [group.id]: options }}
        >
          {children}
        </GroupOptions>
      )}
    </group.Component>
  );
};

// As in the registries: lowest first, those without an order last.
const orderOf = (entry: { order?: number }): number =>
  entry.order ?? Number.MAX_SAFE_INTEGER;

/**
 * The project's entry on the Run button of the top bar. Rendered by the
 * project screen for every project. What is in the dropdown comes from
 * extensions (`api.projectMenu.addItem` and `addGroup`): each entry and
 * group says itself which projects it is for, and this component knows
 * none of them.
 */
export const ProjectRunActions: React.FC<{ project: Project }> = ({
  project,
}) => {
  const { env } = useAppContext();
  const { data: settings } = useGetSettings();
  const isCloud = env === 'cloud';

  const allGroups = useProjectMenuGroups();
  const allItems = useProjectMenuItems();
  const groups = allGroups.filter(
    (group) => !group.when || group.when(project),
  );
  // In the cloud environment the entries that only work on this machine are
  // left out, and the other way around.
  const items = allItems.filter(
    (item) =>
      (!item.when || item.when(project)) &&
      !(isCloud ? item.localOnly : item.cloudOnly),
  );

  // Which entries are busy with something they started.
  const [busyItems, setBusyItems] = React.useState<Record<string, boolean>>({});
  const reportBusy = React.useCallback((id: string, isBusy: boolean) => {
    setBusyItems((previous) =>
      (previous[id] ?? false) === isBusy
        ? previous
        : { ...previous, [id]: isBusy },
    );
  }, []);

  const optionOf = (item: ProjectMenuItem): ProjectRunOption => ({
    id: item.id,
    label: item.name,
    subTitle: item.subTitle,
    icon: <item.icon />,
    dividerBefore: item.dividerBefore,
    isDefault: item.isDefault,
    run: () => item.onSelect({ project, settings }),
    isRunning: busyItems[item.id] ?? false,
  });

  const paletteCommands: RegisteredCommand[] = items.flatMap((item) =>
    item.command
      ? [{ ...item.command, run: () => item.onSelect({ project, settings }) }]
      : [],
  );

  return (
    <>
      {items.map((item) =>
        item.useIsBusy ? (
          <BusyProbe
            key={item.id}
            item={item as ProjectMenuItem & { useIsBusy: () => boolean }}
            onChange={reportBusy}
          />
        ) : null,
      )}
      <GroupOptions
        project={project}
        groups={groups}
        collected={NO_GROUP_OPTIONS}
      >
        {(optionsByGroup) => {
          // Entries and groups in one list by `order`; equal ones stay as
          // they were added, groups first.
          const contributedOptions = [
            ...groups.map((group) => ({
              order: orderOf(group),
              options: optionsByGroup[group.id] ?? NO_OPTIONS,
            })),
            ...items.map((item) => ({
              order: orderOf(item),
              options: [optionOf(item)],
            })),
          ]
            .sort((a, b) => a.order - b.order)
            .flatMap((entry) => entry.options);
          return (
            <ProjectRunRegistration
              project={project}
              contributedOptions={contributedOptions}
              paletteCommands={paletteCommands}
            />
          );
        }}
      </GroupOptions>
    </>
  );
};
