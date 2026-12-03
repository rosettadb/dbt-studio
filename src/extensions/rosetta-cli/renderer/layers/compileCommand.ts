import { path } from '../../../../extensionApi/studio/path';
import { CommandType } from '../../../../extensionApi/studio/types';
import type { Command, Project } from '../../../../extensionApi/studio/types';

/**
 * The command line of a Rosetta CLI command for a project: run in the
 * project's `rosetta` folder, with the installed CLI, on the project's
 * connection (`-s`) unless the command names one.
 */
export const compileCommand = async (
  project: Project,
  settings: any,
  command: Command,
): Promise<string> => {
  const projectPath = path.join(project.path, 'rosetta');
  // Set command missing defaults for rosetta
  if (
    !command.arguments.has('-s') &&
    [CommandType.Rosetta, CommandType.DBTNext].indexOf(command.commandType) > -1
  ) {
    command.arguments.set('-s', `${project.rosettaConnection?.name}`);
  }

  // Prep command stack
  const commandStack: string[] = [];
  // Prep for specific command type
  switch (command.commandType) {
    case CommandType.Rosetta:
      commandStack.push(`"${settings?.rosettaPath}"`);
      break;
    case CommandType.DBTNext:
      commandStack.push(`"${settings?.rosettaPath}"`);
      commandStack.push(`dbt-next`);
      break;
    default:
      break;
  }
  commandStack.push(command.command);

  // Include argument
  if (command.arguments) {
    command.arguments.forEach((tmpCommand, tmpKey) => {
      commandStack.push(`${tmpKey} ${tmpCommand || ''}`);
    });
  }

  return [`cd "${projectPath}" && `].concat(commandStack).join(' ');
};
