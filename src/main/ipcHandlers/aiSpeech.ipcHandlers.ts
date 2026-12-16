import { ipcMain } from 'electron';
import {
  getSpeechCapabilities,
  requestMicrophoneAccess,
  synthesizeSpeech,
  transcribeSpeech,
} from '../services/ai/speech/aiSpeech.service';
import type { AiSpeechAudio } from '../../types/aiSpeech';

const channels = [
  'ai:speech:capabilities',
  'ai:speech:transcribe',
  'ai:speech:synthesize',
  'ai:speech:microphone-access',
];

/** Speech to text and text to speech, by the AI providers that can. */
export const registerAiSpeechHandlers = () => {
  channels.forEach((channel) => ipcMain.removeHandler(channel));

  ipcMain.handle('ai:speech:capabilities', () => getSpeechCapabilities());
  ipcMain.handle(
    'ai:speech:transcribe',
    (_event, input: AiSpeechAudio & { language?: string }) =>
      transcribeSpeech(input),
  );
  ipcMain.handle('ai:speech:synthesize', (_event, input: { text: string }) =>
    synthesizeSpeech(input),
  );
  ipcMain.handle('ai:speech:microphone-access', () =>
    requestMicrophoneAccess(),
  );
};
