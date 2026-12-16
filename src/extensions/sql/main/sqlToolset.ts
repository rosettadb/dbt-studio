import type { AiToolset } from '../../../extensionApi/main';
import { createStudioMonacoTools } from './monaco.tools';

/**
 * The tools that work on the SQL in the open SQL Editor tab: the tab of the
 * connection they are made for, of the one the chat is attached to, or of
 * the one a call names.
 */
export const sqlEditorToolset: AiToolset = {
  id: 'sql.editor',
  title: 'SQL Editor',
  description:
    'Read and replace the SQL in the SQL Editor tab the user has open.',
  tools: [
    {
      name: 'studio_monaco_read',
      description: 'Read the SQL in the open SQL Editor tab',
      readOnly: true,
    },
    {
      name: 'studio_monaco_update',
      description:
        'Replace the SQL in the open SQL Editor tab with corrected SQL',
      readOnly: false,
    },
  ],
  createTools: ({ conversationId, connectionId }) =>
    createStudioMonacoTools(conversationId, { connectionId }),
};
