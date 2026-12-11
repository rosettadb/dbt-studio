/**
 * The pieces the display of a tool call is built from, for the renderers
 * an extension adds with `api.ai.chat.renderers.addToolCall`.
 */
export {
  ChatToolCode,
  ChatToolDuration,
  fileReadToolDisplay,
  fileWriteToolDisplay,
  toolCallLabel,
} from '../../renderer/components/chat/toolCallDisplay';
