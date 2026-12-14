import { app, systemPreferences } from 'electron';
import MainDatabaseService from '../../mainDatabase.service';
import { findAiProvider } from '../providers/aiProviders';
import { savedAiProviderContext } from '../providers/aiProviderContext';
import {
  MAX_SPEECH_AUDIO_BYTES,
  MAX_SPEECH_TEXT_CHARS,
  type AiSpeechAudio,
  type AiSpeechCapabilities,
} from '../../../../types/aiSpeech';

type SpeechKind = 'transcribe' | 'synthesize';

/**
 * Speech for the assistant, done by the AI providers that can: a kind of
 * provider says so with `speech` in its definition (`api.ai.providers.add`).
 * Studio keeps no speech settings of its own. The provider that is used is
 * the active one when its kind has the capability, otherwise the first
 * saved provider whose kind has it.
 */
const providerFor = async (kind: SpeechKind) => {
  const [active, saved] = await Promise.all([
    MainDatabaseService.getActiveProvider(),
    MainDatabaseService.getProviders(),
  ]);
  return [...(active ? [active] : []), ...saved].find((provider) =>
    Boolean(findAiProvider(provider.type)?.speech?.[kind]),
  );
};

const NO_PROVIDER: Record<SpeechKind, string> = {
  transcribe:
    'None of the configured AI providers can turn speech into text. Add one that can (OpenAI) under Settings > AI > Providers.',
  synthesize:
    'None of the configured AI providers can speak text. Add one that can (OpenAI) under Settings > AI > Providers.',
};

export const getSpeechCapabilities =
  async (): Promise<AiSpeechCapabilities> => {
    const [transcriber, speaker] = await Promise.all([
      providerFor('transcribe'),
      providerFor('synthesize'),
    ]);
    return { transcribe: Boolean(transcriber), synthesize: Boolean(speaker) };
  };

/** The words of a recording. */
export const transcribeSpeech = async (
  input: AiSpeechAudio & { language?: string },
): Promise<string> => {
  const data = input?.data;
  if (!(data instanceof Uint8Array) || data.byteLength === 0) {
    throw new Error('The recording is empty.');
  }
  if (data.byteLength > MAX_SPEECH_AUDIO_BYTES) {
    throw new Error(
      'The recording is too long to transcribe (over 25 MB). Record a shorter one.',
    );
  }
  const provider = await providerFor('transcribe');
  const transcribe = provider
    ? findAiProvider(provider.type)?.speech?.transcribe
    : undefined;
  if (!provider || !transcribe) throw new Error(NO_PROVIDER.transcribe);
  const text = await transcribe(savedAiProviderContext(provider), {
    data,
    mimeType: input.mimeType || 'audio/webm',
    language: input.language,
  });
  return (text ?? '').trim();
};

/** A text, spoken. */
export const synthesizeSpeech = async (input: {
  text: string;
}): Promise<AiSpeechAudio> => {
  const text = (input?.text ?? '').trim();
  if (!text) throw new Error('There is nothing to speak.');
  if (text.length > MAX_SPEECH_TEXT_CHARS) {
    throw new Error(
      `The text is too long to speak in one go (over ${MAX_SPEECH_TEXT_CHARS} characters).`,
    );
  }
  const provider = await providerFor('synthesize');
  const synthesize = provider
    ? findAiProvider(provider.type)?.speech?.synthesize
    : undefined;
  if (!provider || !synthesize) throw new Error(NO_PROVIDER.synthesize);
  return synthesize(savedAiProviderContext(provider), { text });
};

/**
 * Asks the operating system for the microphone on behalf of the window.
 * macOS shows its dialog the first time; Windows only tells what the
 * privacy settings say. False means the user has to allow it in the
 * system settings.
 *
 * A Studio that is not packaged is not asked for by its own name: macOS
 * holds the program that started it responsible, and ends Studio on the
 * spot when that program does not declare the microphone. So there the
 * question is never put; an answer macOS already has is still used.
 */
export const requestMicrophoneAccess = async (): Promise<boolean> => {
  if (process.platform === 'darwin') {
    if (
      !app.isPackaged &&
      systemPreferences.getMediaAccessStatus('microphone') === 'not-determined'
    ) {
      return false;
    }
    return systemPreferences.askForMediaAccess('microphone');
  }
  if (process.platform === 'win32') {
    return systemPreferences.getMediaAccessStatus('microphone') !== 'denied';
  }
  return true;
};
