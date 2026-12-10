import type {
  AiProviderContext,
  AiProviderSpeech,
} from '../../../../extensionApi/main';
import { missingApiKeyMessage } from './discovery';

const TRANSCRIPTIONS_URL = 'https://api.openai.com/v1/audio/transcriptions';
const SPEECH_URL = 'https://api.openai.com/v1/audio/speech';
const TRANSCRIPTION_MODEL = 'whisper-1';
const SPEECH_MODEL = 'tts-1';
const SPEECH_VOICE = 'alloy';

/** The file ending the transcription API tells the format of a recording by. */
const extensionOf = (mimeType: string): string => {
  const subtype = mimeType.split(';')[0].split('/')[1] ?? '';
  if (subtype === 'mpeg') return 'mp3';
  if (subtype === 'x-m4a' || subtype === 'mp4') return 'm4a';
  if (subtype === 'x-wav' || subtype === 'wave') return 'wav';
  return subtype || 'webm';
};

const apiKeyOf = async (context: AiProviderContext): Promise<string> => {
  const apiKey = await context.getApiKey();
  if (!apiKey) throw new Error(missingApiKeyMessage('openai'));
  return apiKey;
};

/** What OpenAI said went wrong, or the HTTP status when it said nothing. */
const failureOf = async (response: Response, what: string): Promise<Error> => {
  const detail = await response
    .json()
    .then((body) => body?.error?.message as string | undefined)
    .catch(() => undefined);
  return new Error(
    `OpenAI could not ${what}: ${detail || `${response.status} ${response.statusText}`}`,
  );
};

/** Speech with an OpenAI API key: Whisper for the words, TTS for the voice. */
export const openAiSpeech: AiProviderSpeech = {
  transcribe: async (context, { data, mimeType, language }) => {
    const apiKey = await apiKeyOf(context);
    const form = new FormData();
    form.append(
      'file',
      new Blob([data], { type: mimeType }),
      `speech.${extensionOf(mimeType)}`,
    );
    form.append('model', TRANSCRIPTION_MODEL);
    if (language) form.append('language', language);
    const response = await fetch(TRANSCRIPTIONS_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
    });
    if (!response.ok)
      throw await failureOf(response, 'transcribe the recording');
    const body = (await response.json()) as { text?: string };
    return body.text ?? '';
  },
  synthesize: async (context, { text }) => {
    const apiKey = await apiKeyOf(context);
    const response = await fetch(SPEECH_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: SPEECH_MODEL,
        voice: SPEECH_VOICE,
        input: text,
      }),
    });
    if (!response.ok) throw await failureOf(response, 'speak the text');
    return {
      data: new Uint8Array(await response.arrayBuffer()),
      mimeType: 'audio/mpeg',
    };
  },
};
