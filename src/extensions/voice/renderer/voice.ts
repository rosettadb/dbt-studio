import React from 'react';
import type {
  AiSpeechCapabilities,
  ExtensionRendererApi,
} from '../../../extensionApi/renderer';
import { speechTextOf } from './speechText';
import { watchForSilence, type SilenceVerdict } from './silence';

/**
 * The state of voice in the window: one microphone and one voice, shared by
 * every chat that is open. Everything goes through the public `api.ai`.
 */
export type VoicePhase =
  | 'idle'
  /** The microphone is being opened; nothing is recorded yet. */
  | 'opening'
  | 'recording'
  | 'transcribing'
  | 'speaking';

export interface VoiceState {
  /**
   * Voice mode, a spoken conversation: what is said is sent when the speaker
   * stops talking, the answer is read aloud, and the microphone opens again
   * when the answer was read. Off again with every start of Studio.
   */
  voiceMode: boolean;
  /** The chat voice mode is on for. */
  voiceModeConversationId?: number;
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
/** The reading that is going on; marked when something cuts it short. */
let currentSpeech: { interrupted: boolean } | undefined;

/** Stops what is being read aloud. */
export const stopSpeaking = (): void => {
  if (currentSpeech) currentSpeech.interrupted = true;
  stopCurrentSpeech?.();
};

// ── Recording ──────────────────────────────────────────────────────────

/** The microphone that is being opened; marked when it is not needed. */
let opening: { cancelled: boolean } | undefined;
let recorder: MediaRecorder | undefined;
let recording: Promise<Blob> | undefined;
let recordingTimer: ReturnType<typeof setTimeout> | undefined;
let stopSilenceWatch: (() => void) | undefined;

const releaseRecorder = () => {
  if (recordingTimer) clearTimeout(recordingTimer);
  recordingTimer = undefined;
  stopSilenceWatch?.();
  stopSilenceWatch = undefined;
  recorder?.stream.getTracks().forEach((track) => track.stop());
  recorder = undefined;
};

/** True while nobody can start a recording. */
export const isMicrophoneBusy = (phase: VoicePhase): boolean =>
  phase === 'opening' || phase === 'recording' || phase === 'transcribing';

/**
 * Opens the microphone and records until `finishRecording`. Resolves true
 * once it records, false when it does not: the microphone was busy, or
 * `cancelRecording` came before it was open. With `onStoppedTalking` the
 * microphone is listened to as well: it is called once, when the speaker
 * has stopped talking (`silence`) or said nothing at all (`no-speech`), and
 * whoever started the recording ends it then.
 */
export const startRecording = async (
  onStoppedTalking?: (verdict: Exclude<SilenceVerdict, 'listening'>) => void,
): Promise<boolean> => {
  if (isMicrophoneBusy(state.phase)) return false;
  // The user talks now: whatever is being read aloud stops.
  stopSpeaking();
  const request = { cancelled: false };
  opening = request;
  update({ phase: 'opening' });
  let stream: MediaStream;
  try {
    if (!(await speechApi().requestMicrophone())) {
      throw new Error(
        'Studio is not allowed to use the microphone. Allow it in the system settings and try again.',
      );
    }
    if (request.cancelled) return false;
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    if (!request.cancelled) {
      opening = undefined;
      update({ phase: 'idle' });
    }
    throw error;
  }
  if (request.cancelled) {
    stream.getTracks().forEach((track) => track.stop());
    return false;
  }
  opening = undefined;
  let active: MediaRecorder;
  try {
    active = new MediaRecorder(stream);
  } catch (error) {
    // The microphone is let go again, and another try can start.
    stream.getTracks().forEach((track) => track.stop());
    update({ phase: 'idle' });
    throw error;
  }
  const chunks: Blob[] = [];
  recording = new Promise<Blob>((resolve) => {
    active.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    active.onstop = () =>
      resolve(new Blob(chunks, { type: active.mimeType || 'audio/webm' }));
  });
  recorder = active;
  try {
    active.start();
  } catch (error) {
    releaseRecorder();
    recording = undefined;
    update({ phase: 'idle' });
    throw error;
  }
  // A forgotten microphone closes by itself; what was said is kept until
  // the user ends the recording.
  recordingTimer = setTimeout(() => {
    if (active.state !== 'recording') return;
    if (onStoppedTalking) {
      onStoppedTalking('silence');
      return;
    }
    // Held too long: the microphone closes now (stopping the recorder does
    // not close it), and what was said waits to be sent on the release.
    active.stop();
    active.stream.getTracks().forEach((track) => track.stop());
  }, MAX_RECORDING_MS);
  if (onStoppedTalking) {
    stopSilenceWatch = watchForSilence(stream, (verdict) => {
      // Only for the recording it was started for, while it still runs.
      if (recorder === active && active.state === 'recording') {
        onStoppedTalking(verdict);
      }
    });
  }
  update({ phase: 'recording' });
  return true;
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

/** Drops a recording, or one about to start, without transcribing it. */
export const cancelRecording = (): void => {
  if (opening) opening.cancelled = true;
  opening = undefined;
  if (recorder?.state === 'recording') recorder.stop();
  releaseRecorder();
  recording = undefined;
  if (state.phase === 'opening' || state.phase === 'recording') {
    update({ phase: 'idle' });
  }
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
 * otherwise with the voice of the operating system. Resolves true when the
 * message was read to its end (or has nothing to read), false when the
 * reading was cut short or never started.
 */
export const speakMessage = async (
  messageId: number,
  markdown: string,
): Promise<boolean> => {
  stopSpeaking();
  if (isMicrophoneBusy(state.phase)) return false;
  const text = speechTextOf(markdown);
  if (!text) return true;
  const run = { interrupted: false };
  currentSpeech = run;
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
    return !run.interrupted;
  } finally {
    // A newer reading has put its own stop in place by now; leave it.
    if (currentSpeech === run) {
      currentSpeech = undefined;
      stopCurrentSpeech = undefined;
    }
    if (state.speakingMessageId === messageId && state.phase === 'speaking') {
      update({ phase: 'idle', speakingMessageId: null });
    }
  }
};

// ── Voice mode ─────────────────────────────────────────────────────────

/** The newest message seen in each conversation. */
const newestSeen = new Map<number | undefined, number>();
/** The conversation whose next answer is read aloud, and what it had then. */
let awaited:
  | {
      conversationId?: number;
      afterMessageId: number;
      onAnswerRead?: () => void;
    }
  | undefined;
let candidates: Array<{ messageId: number; content: string }> = [];
let pickTimer: ReturnType<typeof setTimeout> | undefined;
/** Counts the voice sessions: each time voice mode goes on or off. */
let voiceSession = 0;

/**
 * The voice session going on now. What a session started (a recording, an
 * error of it) is acted on only while it is still the one going on.
 */
export const currentVoiceSession = (): number => voiceSession;

const dropAwaitedAnswer = () => {
  if (pickTimer) clearTimeout(pickTimer);
  pickTimer = undefined;
  candidates = [];
  awaited = undefined;
};

/** True while voice mode is on for this chat. */
export const isVoiceModeOnFor = (conversationId: number | undefined): boolean =>
  state.voiceMode && state.voiceModeConversationId === conversationId;

/**
 * Switches voice mode on for a chat, or off. The button of that chat opens
 * the microphone; switching it off closes the microphone and stops reading.
 */
export const setVoiceMode = (on: boolean, conversationId?: number): void => {
  if (on ? isVoiceModeOnFor(conversationId) : !state.voiceMode) return;
  // Off for a chat: only when voice mode is on for that chat.
  if (
    !on &&
    conversationId !== undefined &&
    state.voiceModeConversationId !== conversationId
  ) {
    return;
  }
  voiceSession += 1;
  // An answer of the session before is not read aloud any more.
  dropAwaitedAnswer();
  const wasOn = state.voiceMode;
  update({
    voiceMode: on,
    voiceModeConversationId: on ? conversationId : undefined,
  });
  stopSpeaking();
  if (wasOn) cancelRecording();
};

/**
 * A message was sent in voice mode: its answer is the one to read aloud.
 * `onAnswerRead` is called when that answer was read to its end with voice
 * mode still on (the microphone opens again then, so a conversation needs
 * no clicks); not when the reading was stopped.
 */
export const expectAnswer = (
  conversationId: number | undefined,
  onAnswerRead?: () => void,
): void => {
  awaited = {
    conversationId,
    afterMessageId: newestSeen.get(conversationId) ?? 0,
    onAnswerRead,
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
      const onAnswerRead = awaited?.onAnswerRead;
      awaited = undefined;
      speakMessage(last.messageId, last.content)
        .then((readToTheEnd) => {
          if (readToTheEnd && state.voiceMode && state.phase === 'idle') {
            onAnswerRead?.();
          }
          return undefined;
        })
        .catch(() => undefined);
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
    dropAwaitedAnswer();
    newestSeen.clear();
    speech = undefined;
    state = INITIAL;
    listeners.forEach((listener) => listener());
  };
};
