import {
  NO_SPEECH_MS,
  SILENCE_MS,
  SILENCE_SAMPLE_MS,
  createSilenceDetector,
  loudnessOf,
  watchForSilence,
} from '../../../../src/extensions/voice/renderer/silence';

// When a recording ends by itself: once the speaker has stopped talking,
// or when nothing was said at all.

const QUIET = 0.002;
const SPEECH = 0.2;

/** Pushes one loudness every 100 ms and returns the verdicts. */
const feed = (
  detector: ReturnType<typeof createSilenceDetector>,
  startAt: number,
  levels: number[],
) => levels.map((level, index) => detector.push(level, startAt + index * 100));

const repeat = (level: number, times: number) =>
  Array.from({ length: times }, () => level);

describe('createSilenceDetector', () => {
  it('ends the recording once it has been quiet for a while after speech', () => {
    const detector = createSilenceDetector(0);
    const samplesOfSilence = SILENCE_MS / 100;

    // The last loud sample is at 1400 ms; 1500 ms later it has been quiet
    // for long enough.
    const verdicts = feed(detector, 0, [
      ...repeat(QUIET, 5),
      ...repeat(SPEECH, 10),
      ...repeat(QUIET, samplesOfSilence),
    ]);

    // Still listening through the speech and the pause after it...
    expect(new Set(verdicts.slice(0, -1))).toEqual(new Set(['listening']));
    // ...until the pause is as long as it takes
    expect(verdicts[verdicts.length - 1]).toBe('silence');
  });

  it('keeps listening through the short pauses of someone who is talking', () => {
    const detector = createSilenceDetector(0);

    const verdicts = feed(detector, 0, [
      ...repeat(SPEECH, 5),
      ...repeat(QUIET, 10),
      ...repeat(SPEECH, 5),
      ...repeat(QUIET, 10),
      ...repeat(SPEECH, 5),
    ]);

    expect(new Set(verdicts)).toEqual(new Set(['listening']));
  });

  it('ends a recording in which nothing is said', () => {
    const detector = createSilenceDetector(0);
    const samples = NO_SPEECH_MS / 100;

    const verdicts = feed(detector, 0, repeat(QUIET, samples + 1));

    expect(new Set(verdicts.slice(0, -1))).toEqual(new Set(['listening']));
    expect(verdicts[verdicts.length - 1]).toBe('no-speech');
  });

  it('does not take one loud click for speech', () => {
    const detector = createSilenceDetector(0);

    const verdicts = feed(detector, 0, [
      QUIET,
      SPEECH,
      // Quiet for longer than the pause that ends speech
      ...repeat(QUIET, SILENCE_MS / 100 + 5),
    ]);

    expect(verdicts).not.toContain('silence');
  });

  it('tells speech from the steady noise of a loud room', () => {
    const detector = createSilenceDetector(0);
    const roomNoise = 0.02;

    // The noise alone is louder than speech in a quiet room, and still not
    // speech: after ten seconds of it nothing was said.
    const noiseOnly = feed(
      detector,
      0,
      repeat(roomNoise, NO_SPEECH_MS / 100 + 1),
    );
    expect(noiseOnly[noiseOnly.length - 1]).toBe('no-speech');

    const other = createSilenceDetector(0);
    const verdicts = feed(other, 0, [
      ...repeat(roomNoise, 5),
      ...repeat(SPEECH, 10),
      ...repeat(roomNoise, SILENCE_MS / 100 + 1),
    ]);
    expect(verdicts[verdicts.length - 1]).toBe('silence');
  });
});

describe('loudnessOf', () => {
  it('is the root mean square of the samples', () => {
    expect(loudnessOf(new Float32Array([]))).toBe(0);
    expect(loudnessOf(new Float32Array([0, 0, 0]))).toBe(0);
    expect(loudnessOf(new Float32Array([0.5, -0.5, 0.5, -0.5]))).toBeCloseTo(
      0.5,
    );
    expect(loudnessOf(new Float32Array([1, 0, 0, 0]))).toBeCloseTo(0.5);
  });
});

describe('watchForSilence', () => {
  const stream = {} as MediaStream;
  let level = QUIET;
  let closed = 0;
  let disconnected = 0;

  class FakeAudioContext {
    createMediaStreamSource() {
      return {
        connect: () => undefined,
        disconnect: () => {
          disconnected += 1;
        },
      };
    }

    createAnalyser() {
      return {
        fftSize: 0,
        getFloatTimeDomainData: (samples: Float32Array) => samples.fill(level),
      };
    }

    close() {
      closed += 1;
      return Promise.resolve();
    }
  }

  beforeEach(() => {
    jest.useFakeTimers();
    level = QUIET;
    closed = 0;
    disconnected = 0;
    (window as any).AudioContext = FakeAudioContext;
  });

  afterEach(() => {
    jest.useRealTimers();
    delete (window as any).AudioContext;
  });

  it('says once that the speaker stopped talking, and lets go of the microphone', () => {
    const onQuiet = jest.fn();
    const stop = watchForSilence(stream, onQuiet);
    expect(stop).toEqual(expect.any(Function));

    level = SPEECH;
    jest.advanceTimersByTime(1000);
    expect(onQuiet).not.toHaveBeenCalled();

    level = QUIET;
    jest.advanceTimersByTime(SILENCE_MS + SILENCE_SAMPLE_MS);
    expect(onQuiet).toHaveBeenCalledTimes(1);
    expect(onQuiet).toHaveBeenCalledWith('silence');
    expect(closed).toBe(1);
    expect(disconnected).toBe(1);

    // Nothing more comes after that
    jest.advanceTimersByTime(NO_SPEECH_MS * 2);
    expect(onQuiet).toHaveBeenCalledTimes(1);
  });

  it('says so when nothing was said', () => {
    const onQuiet = jest.fn();
    watchForSilence(stream, onQuiet);

    jest.advanceTimersByTime(NO_SPEECH_MS + SILENCE_SAMPLE_MS);

    expect(onQuiet).toHaveBeenCalledWith('no-speech');
  });

  it('stops watching when told to, without saying anything', () => {
    const onQuiet = jest.fn();
    const stop = watchForSilence(stream, onQuiet);

    stop?.();
    stop?.();
    jest.advanceTimersByTime(NO_SPEECH_MS * 2);

    expect(onQuiet).not.toHaveBeenCalled();
    expect(closed).toBe(1);
  });

  it('watches nothing where the window cannot measure sound', () => {
    delete (window as any).AudioContext;
    expect(watchForSilence(stream, jest.fn())).toBeUndefined();

    (window as any).AudioContext = class {
      constructor() {
        throw new Error('not allowed');
      }
    };
    expect(watchForSilence(stream, jest.fn())).toBeUndefined();
  });
});
