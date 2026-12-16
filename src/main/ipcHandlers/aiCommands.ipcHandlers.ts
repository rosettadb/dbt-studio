import { ipcMain } from 'electron';
import {
  listAiCommands,
  resolveAiCommandPrompt,
  type AiCommandContext,
} from '../services/ai/commands/aiCommands';

const channels = ['ai:commands:list', 'ai:commands:prompt'];

/** The slash commands of the chat that the main process has. */
export const registerAiCommandsHandlers = () => {
  channels.forEach((channel) => ipcMain.removeHandler(channel));

  ipcMain.handle('ai:commands:list', (_event, { scope }: { scope: string }) =>
    listAiCommands(scope),
  );

  ipcMain.handle(
    'ai:commands:prompt',
    (
      _event,
      {
        name,
        args,
        context,
      }: { name: string; args: string; context: AiCommandContext },
    ) => resolveAiCommandPrompt(name, args, context),
  );
};
