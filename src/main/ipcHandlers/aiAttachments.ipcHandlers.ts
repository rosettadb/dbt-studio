import {
  BrowserWindow,
  dialog,
  ipcMain,
  type OpenDialogOptions,
} from 'electron';
import {
  listAttachmentKinds,
  readAttachmentFile,
} from '../services/ai/attachments/attachmentHandlers';
import {
  MAX_CHAT_ATTACHMENTS_PER_MESSAGE,
  type ChatTextAttachment,
} from '../../types/chatAttachments';

const channels = ['ai:attachments:kinds', 'ai:attachments:select'];

/** The files a chat can attach as text, read by extensions. */
export const registerAiAttachmentsHandlers = () => {
  channels.forEach((channel) => ipcMain.removeHandler(channel));

  ipcMain.handle(
    'ai:attachments:kinds',
    (_event, { scope }: { scope: string }) => listAttachmentKinds(scope),
  );

  // Opens the file dialog and reads what was picked. A file that cannot be
  // read fails the whole pick, with the reason.
  ipcMain.handle(
    'ai:attachments:select',
    async (
      event,
      {
        scope,
        conversationId,
        max,
      }: { scope: string; conversationId?: number; max?: number },
    ): Promise<ChatTextAttachment[]> => {
      const kinds = listAttachmentKinds(scope);
      if (kinds.length === 0) return [];

      const allowed = Math.max(
        0,
        Math.min(
          MAX_CHAT_ATTACHMENTS_PER_MESSAGE,
          Number.isFinite(max)
            ? Math.trunc(max as number)
            : MAX_CHAT_ATTACHMENTS_PER_MESSAGE,
        ),
      );
      const options: OpenDialogOptions = {
        title: 'Attach files for AI Agent',
        properties: ['openFile', 'multiSelections'],
        filters: [
          {
            name: 'All supported files',
            extensions: Array.from(
              new Set(kinds.flatMap((kind) => kind.extensions)),
            ),
          },
          ...kinds.map((kind) => ({
            name: kind.label,
            extensions: kind.extensions,
          })),
        ],
      };
      const parent = BrowserWindow.fromWebContents(event.sender);
      const result = parent
        ? await dialog.showOpenDialog(parent, options)
        : await dialog.showOpenDialog(options);
      if (result.canceled) return [];
      if (result.filePaths.length > allowed) {
        throw new Error(
          `Attach at most ${allowed} more file${allowed === 1 ? '' : 's'}.`,
        );
      }
      return Promise.all(
        result.filePaths.map((filePath) =>
          readAttachmentFile(filePath, { scope, conversationId }),
        ),
      );
    },
  );
};
