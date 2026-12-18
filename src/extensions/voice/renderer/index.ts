import type {
  ExtensionRendererApi,
  ExtensionRendererModule,
} from '../../../extensionApi/renderer';
import {
  DictateButton,
  ReadAloudButton,
  VoiceConversationButton,
} from './VoiceButtons';
import {
  bindVoice,
  getVoiceState,
  isVoiceModeOnFor,
  refreshCapabilities,
  setVoiceMode,
} from './voice';

/**
 * UI half of the Voice extension. It adds to the chat what any extension
 * can add (`api.ai.chat`) and speaks and listens through `api.ai.speech`;
 * it reaches nothing else of Studio.
 */
const activate = (api: ExtensionRendererApi): void => {
  // Closes the microphone and stops reading when the extension goes off.
  api.subscriptions.push({ dispose: bindVoice(api) });

  api.ai.chat.input.addAction({
    id: 'voice.dictate',
    order: 100,
    Component: DictateButton,
  });
  api.ai.chat.input.addAction({
    id: 'voice.conversation',
    order: 100,
    placement: 'send',
    Component: VoiceConversationButton,
  });
  api.ai.chat.message.addAction({
    id: 'voice.read-aloud',
    order: 100,
    Component: ReadAloudButton,
  });
  api.ai.chat.commands.add({
    id: 'voice.mode',
    name: 'voice',
    description: 'Turn voice mode on or off',
    argumentHint: '[on|off]',
    run: async ({ args, conversationId }) => {
      await refreshCapabilities();
      const wanted = args.trim().toLowerCase();
      const on = wanted ? wanted !== 'off' : !isVoiceModeOnFor(conversationId);
      if (on && !getVoiceState().capabilities?.transcribe) {
        throw new Error(
          'Voice mode needs an AI provider that turns speech into text. Add one (OpenAI) under Settings > AI > Providers.',
        );
      }
      setVoiceMode(on, conversationId);
    },
  });
};

export const voiceRenderer: ExtensionRendererModule = { activate };
