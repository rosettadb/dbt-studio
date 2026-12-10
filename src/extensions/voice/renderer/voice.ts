import React from 'react';
import type {
  AiSpeechCapabilities,
  ExtensionRendererApi,
} from '../../../extensionApi/renderer';
import { speechTextOf } from './speechText';

/**
 * The state of voice in the window: one microphone and one voice, shared by
 * every chat that is open. Everything goes through the public `api.ai`.
 */
export type VoicePhase = 'idle' | 'recording' | 'transcribing' | 'speaking';

export interface VoiceState {
  /**
   * Voice mode: what is dictated is sent right away, and the answer to it
   * is read aloud. Off again with every start of Studio.
   */
  voiceMode: boolean;
  phase: VoicePhase;
  /** The message that is being read aloud. */
  speakingMessageId: number | null;
  /** Null until the providers were asked. */
  capabilities: AiSpeechCapabilities | null;
}

/** A recording ends by itself after this long. */
export const MAX_RECORDING_MS = 120_000;

const INITIAL: VoiceState = {
  voiceMode: false,
  phase: 'idle',
  speakingMessageId: null,
  capabilities: null,
};

let speech: ExtensionRendererApi['ai']['speech'] | undefined;
let state: VoiceState = INITIAL;
const listeners = new Set<() => void>();

const update = (patch: Partial<VoiceState>) => {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const getVoiceState = (): VoiceState => state;

export const useVoiceState = (): VoiceState =>
  React.useSyncExternalStore(subscribe, getVoiceState);

const speechApi = () => {
  if (!speech) throw new Error('The Voice extension is switched off.');
  return speech;
};

/** Asks what the configured AI providers can do with speech. */
export const refreshCapabilities = async (): Promise<void> => {
  if (!speech) return;
  try {
    update({ capabilities: await speech.capabilities() });
  } catch {
    update({ capabilities: { transcribe: false, synthesize: false } });
  }
};

let stopCurrentSpeech: (() => void) | undefined;

/** Stops what is being read aloud. */
export const stopSpeaking = (): void => {
  stopCurrentSpeech?.();
};

// ── Recording ──────────────────────────────────────────────────────────

let recorder: MediaRecorder | undefined;
let recording: Promise<Blob> | undefined;
let recordingTimer: ReturnType<typeof setTimeout> | undefined;

const releaseRecorder = () => {
  if (recordingTimer) clearTimeout(recordingTimer);
  recordingTimer = undefined;
  recorder?.stream.getTracks().forEach((track) => track.stop());
  recorder = undefined;
};

/** Opens the microphone and records until `finishRecording`. */
export const startRecording = async (): Promise<void> => {
  if (state.phase === 'recording' || state.phase === 'transcribing') return;
  // The user talks now: whatever is being read aloud stops.
  stopSpeaking();
  if (!(await speechApi().requestMicrophone())) {
    throw new Error(
      'Studio is not allowed to use the microphone. Allow it in the system settings and try again.',
    );
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const active = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recording = new Promise<Blob>((resolve) => {
    active.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    active.onstop = () =>
      resolve(new Blob(chunks, { type: active.mimeType || 'audio/webm' }));
  });
  recorder = active;
  active.start();
  // A forgotten microphone closes by itself; what was said is kept until
  // the user ends the recording.
  recordingTimer = setTimeout(() => {
    if (active.state === 'recording') active.stop();
  }, MAX_RECORDING_MS);
  update({ phase: 'recording' });
};

/** Ends the recording and returns its words. Empty when nothing was said. */
export const finishRecording = async (): Promise<string> => {
  const active = recorder;
  const pending = recording;
  if (!active || !pending) return '';
  update({ phase: 'transcribing' });
  try {
    if (active.state === 'recording') active.stop();
    const audio = await pending;
    releaseRecorder();
    recording = undefined;
    if (audio.size === 0) return '';
    return (await speechApi().transcribe(audio)).trim();
  } finally {
    releaseRecorder();
    recording = undefined;
    update({ phase: 'idle' });
  }
};

/** Drops a recording without transcribing it. */
export const cancelRecording = (): void => {
  if (recorder?.state === 'recording') recorder.stop();
  releaseRecorder();
  recording = undefined;
  if (state.phase === 'recording') update({ phase: 'idle' });
};

// ── Reading aloud ──────────────────────────────────────────────────────

const playAudio = (audio: Blob): Promise<void> =>
  new Promise<void>((resolve, reject) => {
    const url = URL.createObjectURL(audio);
    const player = new Audio(url);
    const done = () => {
      player.pause();
      URL.revokeObjectURL(url);
      resolve();
    };
    stopCurrentSpeech = done;
    player.onended = done;
    player.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('The audio of the answer could not be played.'));
    };
    player.play().catch(reject);
  });

const speakWithSystemVoice = (text: string): Promise<void> =>
  new Promise<void>((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.onend = () => resolve();
    utterance.onerror = () => resolve();
    stopCurrentSpeech = () => {
      window.speechSynthesis.cancel();
      resolve();
    };
    window.speechSynthesis.speak(utterance);
  });

/**
 * Reads a message aloud: with the voice of an AI provider that has one,
 * otherwise with the voice of the operating system.
 */
export const speakMessage = async (
  messageId: number,
  markdown: string,
): Promise<void> => {
  stopSpeaking();
  if (state.phase === 'recording' || state.phase === 'transcribing') return;
  const text = speechTextOf(markdown);
  if (!text) return;
  update({ phase: 'speaking', speakingMessageId: messageId });
  let stopped = false;
  stopCurrentSpeech = () => {
    stopped = true;
  };
  try {
    if (state.capabilities?.synthesize) {
      const audio = await speechApi().synthesize(text);
      // Stopped while the audio was being made.
      if (!stopped) await playAudio(audio);
    } else if ('speechSynthesis' in window) {
      await speakWithSystemVoice(text);
    } else {
      throw new Error(
        'Nothing here can read text aloud: add an AI provider with a voice (OpenAI) under Settings > AI > Providers.',
      );
    }
  } finally {
    stopCurrentSpeech = undefined;
    if (state.speakingMessageId === messageId && state.phase === 'speaking') {
      update({ phase: 'idle', speakingMessageId: null });
    }
  }
};

// ── Voice mode ─────────────────────────────────────────────────────────

/** The newest message seen in each conversation. */
const newestSeen = new Map<number | undefined, number>();
/** The conversation whose next answer is read aloud, and what it had then. */
let awaited: { conversationId?: number; afterMessageId: number } | undefined;
let candidates: Array<{ messageId: number; content: string }> = [];
let pickTimer: ReturnType<typeof setTimeout> | undefined;

export const setVoiceMode = (on: boolean): void => {
  if (!on) {
    awaited = undefined;
    stopSpeaking();
  }
  update({ voiceMode: on });
};

/** A dictated message was sent: its answer is the one to read aloud. */
export const expectAnswer = (conversationId: number | undefined): void => {
  awaited = {
    conversationId,
    afterMessageId: newestSeen.get(conversationId) ?? 0,
  };
};

/**
 * Called for every finished assistant message that is on screen. In voice
 * mode the last message of the awaited answer is read aloud, once.
 */
export const noteAssistantMessage = (
  conversationId: number | undefined,
  messageId: number,
  content: string,
  isStreaming: boolean,
): void => {
  const isAwaited =
    state.voiceMode &&
    !isStreaming &&
    awaited !== undefined &&
    awaited.conversationId === conversationId &&
    messageId > awaited.afterMessageId;
  if (isAwaited) {
    candidates.push({ messageId, content });
    // The messages of one answer arrive in the same render: wait for all of
    // them and read the last one.
    pickTimer ??= setTimeout(() => {
      pickTimer = undefined;
      const last = candidates.reduce((newest, candidate) =>
        candidate.messageId > newest.messageId ? candidate : newest,
      );
      candidates = [];
      awaited = undefined;
      speakMessage(last.messageId, last.content).catch(() => undefined);
    }, 0);
  }
  if (!isStreaming) {
    newestSeen.set(
      conversationId,
      Math.max(newestSeen.get(conversationId) ?? 0, messageId),
    );
  }
};

// ── Lifetime ───────────────────────────────────────────────────────────

/** Connects voice to the speech of Studio. Returns what undoes it. */
export const bindVoice = (api: ExtensionRendererApi): (() => void) => {
  speech = api.ai.speech;
  refreshCapabilities().catch(() => undefined);
  return () => {
    cancelRecording();
    stopSpeaking();
    if (pickTimer) clearTimeout(pickTimer);
    pickTimer = undefined;
    candidates = [];
    awaited = undefined;
    newestSeen.clear();
    speech = undefined;
    state = INITIAL;
    listeners.forEach((listener) => listener());
  };
};
