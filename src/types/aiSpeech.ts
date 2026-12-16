/** Recorded or generated speech, as it crosses between the two processes. */
export interface AiSpeechAudio {
  data: Uint8Array;
  /** `audio/webm`, `audio/mpeg`, ... */
  mimeType: string;
}

/** What the configured AI providers can do with speech right now. */
export interface AiSpeechCapabilities {
  /** Speech to text. */
  transcribe: boolean;
  /** Text to speech. */
  synthesize: boolean;
}

/** The longest recording that is transcribed in one call (25 MB). */
export const MAX_SPEECH_AUDIO_BYTES = 25 * 1024 * 1024;
/** The longest text that is spoken in one call. */
export const MAX_SPEECH_TEXT_CHARS = 4000;
