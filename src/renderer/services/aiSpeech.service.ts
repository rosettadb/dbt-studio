// Speech for the assistant: the main process has the AI providers do it.
import { client } from '../config/client';
import type { AiSpeechAudio, AiSpeechCapabilities } from '../../types/aiSpeech';

export type { AiSpeechCapabilities };

/** What the configured AI providers can do with speech right now. */
export const getSpeechCapabilities =
  async (): Promise<AiSpeechCapabilities> => {
    const { data } = await client.get<AiSpeechCapabilities>(
      'ai:speech:capabilities',
    );
    return data;
  };

/** The words of a recording. */
export const transcribeSpeech = async (
  audio: Blob,
  options: { language?: string } = {},
): Promise<string> => {
  const { data } = await client.post<
    AiSpeechAudio & { language?: string },
    string
  >('ai:speech:transcribe', {
    data: new Uint8Array(await audio.arrayBuffer()),
    mimeType: audio.type,
    language: options.language,
  });
  return data;
};

/** A text, spoken: the audio to play. */
export const synthesizeSpeech = async (text: string): Promise<Blob> => {
  const { data } = await client.post<{ text: string }, AiSpeechAudio>(
    'ai:speech:synthesize',
    { text },
  );
  return new Blob([data.data], { type: data.mimeType });
};

/**
 * Asks the operating system for the microphone. False when the user has to
 * allow it in the system settings first.
 */
export const requestMicrophoneAccess = async (): Promise<boolean> => {
  const { data } = await client.get<boolean>('ai:speech:microphone-access');
  return data;
};
