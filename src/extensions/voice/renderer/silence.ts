/**
 * Notices that the speaker has stopped talking, from the loudness of the
 * microphone. A recording ends by itself once speech was heard and it has
 * been quiet for `SILENCE_MS`, or when nothing was said at all for
 * `NO_SPEECH_MS`.
 */

/** How long it has to stay quiet after speech before the recording ends. */
export const SILENCE_MS = 1500;
/** A recording in which nothing is said ends after this long. */
export const NO_SPEECH_MS = 10_000;
/** How often the loudness is looked at. */
export const SILENCE_SAMPLE_MS = 100;

/**
 * The loudness (root mean square of the samples, 0 to 1) that counts as
 * speech in a quiet room, and the most it is raised to in a loud one.
 */
const MIN_SPEECH_LEVEL = 0.015;
const MAX_SPEECH_LEVEL = 0.1;
/** Speech is this many times louder than the noise of the room. */
const SPEECH_TO_NOISE = 3;
/** Loud samples in a row before it counts as speech (a click is not). */
const SPEECH_SAMPLES = 2;

export type SilenceVerdict = 'listening' | 'silence' | 'no-speech';

export interface SilenceDetector {
  /** Takes the loudness at `now` (milliseconds) and says where things are. */
  push: (level: number, now: number) => SilenceVerdict;
}

export const createSilenceDetector = (startedAt: number): SilenceDetector => {
  let heardSpeech = false;
  let loudSamples = 0;
  let lastLoudAt = startedAt;
  // The quietest the room gets. It creeps up slowly so a room that became
  // louder is followed, and drops at once with every quiet moment.
  let noiseFloor: number | undefined;

  return {
    push(level, now) {
      noiseFloor =
        noiseFloor === undefined
          ? level
          : Math.min(level, noiseFloor * 1.01 + 0.0001);
      const speechLevel = Math.min(
        MAX_SPEECH_LEVEL,
        Math.max(MIN_SPEECH_LEVEL, noiseFloor * SPEECH_TO_NOISE),
      );

      if (level >= speechLevel) {
        loudSamples += 1;
        if (loudSamples >= SPEECH_SAMPLES) heardSpeech = true;
        if (heardSpeech) lastLoudAt = now;
        return 'listening';
      }
      loudSamples = 0;

      if (heardSpeech) {
        return now - lastLoudAt >= SILENCE_MS ? 'silence' : 'listening';
      }
      return now - startedAt >= NO_SPEECH_MS ? 'no-speech' : 'listening';
    },
  };
};

/** The loudness of a block of samples (-1 to 1 each). */
export const loudnessOf = (samples: Float32Array): number => {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let index = 0; index < samples.length; index += 1) {
    sum += samples[index] * samples[index];
  }
  return Math.sqrt(sum / samples.length);
};

/**
 * Watches a microphone stream and calls `onQuiet` once, when the speaker
 * has stopped talking or never started. Returns what ends the watch, or
 * undefined where the window cannot measure sound (the recording then ends
 * only by hand).
 */
export const watchForSilence = (
  stream: MediaStream,
  onQuiet: (verdict: Exclude<SilenceVerdict, 'listening'>) => void,
): (() => void) | undefined => {
  const AudioContextClass: typeof AudioContext | undefined =
    (window as any).AudioContext ?? (window as any).webkitAudioContext;
  if (!AudioContextClass) return undefined;

  let context: AudioContext;
  let source: MediaStreamAudioSourceNode;
  let analyser: AnalyserNode;
  try {
    context = new AudioContextClass();
    source = context.createMediaStreamSource(stream);
    analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    source.connect(analyser);
  } catch {
    return undefined;
  }

  const samples = new Float32Array(analyser.fftSize);
  const detector = createSilenceDetector(Date.now());
  let timer: ReturnType<typeof setInterval> | undefined;

  const stop = () => {
    if (timer === undefined) return;
    clearInterval(timer);
    timer = undefined;
    try {
      source.disconnect();
    } catch {
      // Already disconnected.
    }
    context.close().catch(() => undefined);
  };

  timer = setInterval(() => {
    analyser.getFloatTimeDomainData(samples);
    const verdict = detector.push(loudnessOf(samples), Date.now());
    if (verdict === 'listening') return;
    stop();
    onQuiet(verdict);
  }, SILENCE_SAMPLE_MS);

  return stop;
};
