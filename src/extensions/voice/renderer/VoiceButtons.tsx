import React from 'react';
import {
  Box,
  CircularProgress,
  IconButton,
  Tooltip,
  Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import CloseIcon from '@mui/icons-material/Close';
import GraphicEqIcon from '@mui/icons-material/GraphicEq';
import MicIcon from '@mui/icons-material/Mic';
import StopIcon from '@mui/icons-material/Stop';
import VolumeUpIcon from '@mui/icons-material/VolumeUp';
import { toast } from 'react-toastify';
import type {
  ChatInputActionProps,
  ChatMessageActionProps,
  ChatSendActionProps,
} from '../../../extensionApi/renderer';
import {
  cancelRecording,
  currentVoiceSession,
  expectAnswer,
  finishRecording,
  isMicrophoneBusy,
  isVoiceModeOnFor,
  noteAssistantMessage,
  refreshCapabilities,
  setVoiceMode,
  speakMessage,
  startRecording,
  stopSpeaking,
  useVoiceState,
  type VoicePhase,
} from './voice';

const messageOf = (error: unknown, fallback: string): string =>
  (error instanceof Error ? error.message : String(error ?? '')).replace(
    /^Error invoking remote method '[^']+': (?:\w*Error: )?/,
    '',
  ) || fallback;

/** A shorter press is a click, not something that was said. */
const MIN_HOLD_MS = 300;

/**
 * The microphone next to Send: it records while it is held down (with the
 * mouse, or Space or Enter on the keyboard), and letting go sends what was
 * said together with what is typed. Shown when an AI provider can
 * transcribe.
 */
export const DictateButton: React.FC<ChatInputActionProps> = (props) => {
  const { disabled, conversationId, isHidden } = props;
  const { phase, capabilities } = useVoiceState();
  // What the chat is like when a recording ends, not when it started.
  const latest = React.useRef(props);
  latest.current = props;
  const [step, setStep] = React.useState<'idle' | 'held' | 'transcribing'>(
    'idle',
  );
  // Set at once, unlike the state: the press that is going on, and the
  // chat it was started in.
  const hold = React.useRef<{
    recordingSince?: number;
    conversationId?: number;
  } | null>(null);

  // The providers may have changed since the last chat was opened.
  React.useEffect(() => {
    refreshCapabilities().catch(() => undefined);
  }, []);

  const drop = React.useCallback(() => {
    if (!hold.current) return;
    hold.current = null;
    setStep('idle');
    cancelRecording();
  }, []);

  // A chat that goes away takes its open microphone with it.
  React.useEffect(() => drop, [drop]);
  // Another conversation is shown, or the chat is hidden: the press ends,
  // what was said is not sent anywhere.
  React.useEffect(() => {
    if (!hold.current) return;
    if (isHidden || hold.current.conversationId !== conversationId) drop();
  }, [conversationId, isHidden, drop]);

  if (!capabilities?.transcribe) return null;

  const isUnavailable = disabled || isMicrophoneBusy(phase);

  const press = async () => {
    if (hold.current || isUnavailable) return;
    const current: { recordingSince?: number; conversationId?: number } = {
      conversationId: latest.current.conversationId,
    };
    hold.current = current;
    setStep('held');
    try {
      if (await startRecording()) current.recordingSince = Date.now();
    } catch (error) {
      if (hold.current === current) {
        hold.current = null;
        setStep('idle');
      }
      toast.error(messageOf(error, 'Voice input failed.'));
    }
  };

  const release = async () => {
    if (!hold.current) return;
    const { recordingSince, conversationId: heldIn } = hold.current;
    if (
      recordingSince === undefined ||
      Date.now() - recordingSince < MIN_HOLD_MS
    ) {
      // A tap, not a hold: the tooltip says how it works.
      drop();
      return;
    }
    hold.current = null;
    setStep('transcribing');
    try {
      const words = await finishRecording();
      const chat = latest.current;
      if (!words) {
        toast.info('Nothing was heard.');
        return;
      }
      const message = [chat.text.trim(), words].filter(Boolean).join(' ');
      // Another conversation may be shown by now: it is not sent there.
      if (chat.disabled || chat.conversationId !== heldIn) {
        chat.setText(message);
      } else {
        chat.send(message);
      }
    } catch (error) {
      toast.error(messageOf(error, 'Voice input failed.'));
    } finally {
      setStep('idle');
    }
  };

  const isRecording = step === 'held' && phase === 'recording';
  let title = 'Hold to talk, let go to send';
  if (step === 'held') title = isRecording ? 'Let go to send' : 'One moment…';
  if (step === 'transcribing') title = 'Transcribing…';

  const isHoldKey = (event: React.KeyboardEvent) =>
    event.key === ' ' || event.key === 'Enter';

  return (
    // Above, as the button next to it: below, at the bottom of the window,
    // it would stick out of the window and give it scrollbars.
    <Tooltip title={title} placement="top" arrow disableInteractive>
      <span>
        <IconButton
          size="small"
          aria-label={title}
          aria-pressed={step === 'held'}
          color={isRecording ? 'error' : 'default'}
          // A press that is going on can always be ended.
          disabled={step !== 'held' && isUnavailable}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            // Letting go counts wherever the pointer is by then.
            event.currentTarget.setPointerCapture?.(event.pointerId);
            press();
          }}
          onPointerUp={release}
          onPointerCancel={drop}
          onKeyDown={(event) => {
            if (!isHoldKey(event)) return;
            event.preventDefault();
            if (!event.repeat) press();
          }}
          onKeyUp={(event) => {
            if (!isHoldKey(event)) return;
            event.preventDefault();
            release();
          }}
          // The window lost the focus: the release would never arrive.
          onBlur={drop}
          sx={{ width: 24, height: 24, touchAction: 'none' }}
        >
          {step === 'transcribing' ? (
            <CircularProgress size={14} color="inherit" />
          ) : (
            <MicIcon sx={{ fontSize: 16 }} />
          )}
        </IconButton>
      </span>
    </Tooltip>
  );
};

/** How much wider the button gets while the conversation is live. */
const LIVE_EXTRA_WIDTH_PX = 50;
/** Where each bar of the moving waves starts, so they move unevenly. */
const WAVE_BAR_DELAYS_S = [-0.2, -0.5, 0, -0.35, -0.1, -0.45, -0.25];

/**
 * The waves of a live voice conversation: bars that rise and fall, slowly
 * while it listens and faster while the answer is read.
 */
const ConversationWaves: React.FC<{ isSpeaking: boolean }> = ({
  isSpeaking,
}) => (
  <Box
    component="span"
    aria-hidden
    sx={{
      display: 'flex',
      alignItems: 'center',
      gap: '2px',
      height: 16,
      '@keyframes voiceConversationWave': {
        '0%, 100%': { height: 4 },
        '50%': { height: 15 },
      },
      '& > span': {
        width: '2.5px',
        height: 8,
        borderRadius: 2,
        bgcolor: 'currentColor',
        animation: `voiceConversationWave ${isSpeaking ? 0.5 : 1.1}s ease-in-out infinite`,
        '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
      },
    }}
  >
    {WAVE_BAR_DELAYS_S.map((delay) => (
      <span key={delay} style={{ animationDelay: `${delay}s` }} />
    ))}
  </Box>
);

const CONVERSATION_STATUS: Partial<Record<VoicePhase, string>> = {
  opening: 'One moment…',
  recording: 'Listening…',
  transcribing: 'Transcribing…',
  speaking: 'Speaking…',
};

/**
 * In the place of Send while there is nothing to send: starts a spoken
 * conversation (voice mode) and ends it. What is said is sent when the
 * speaker stops talking, the answer is read aloud, then the microphone
 * opens again. Send shows when no AI provider can transcribe.
 */
export const VoiceConversationButton: React.FC<ChatSendActionProps> = (
  props,
) => {
  const { conversationId, disabled, isEmpty, isHidden, sendButton, size } =
    props;
  const { phase, capabilities } = useVoiceState();
  const isOn = isVoiceModeOnFor(conversationId);
  // What the chat is like when a recording ends, not when it started.
  const latest = React.useRef(props);
  latest.current = props;

  // Ends the voice session that was going on when something started, if it
  // still is: a late result of an old session leaves the current one alone.
  const endSession = React.useCallback((session: number, show: () => void) => {
    if (currentVoiceSession() !== session) return;
    setVoiceMode(false);
    show();
  }, []);

  const sendWhatWasSaid = React.useCallback(async () => {
    const startedIn = latest.current.conversationId;
    const session = currentVoiceSession();
    try {
      const words = await finishRecording();
      const chat = latest.current;
      if (!words) {
        endSession(session, () =>
          toast.info('Nothing was heard. The voice conversation has ended.'),
        );
        return;
      }
      // Said in another conversation: it is not sent here, nor added to
      // what is typed here.
      if (chat.conversationId !== startedIn) return;
      const message = [chat.text.trim(), words].filter(Boolean).join(' ');
      // The voice conversation it was said in has ended, or a message is
      // being answered already: the words are kept in the input.
      if (chat.disabled || currentVoiceSession() !== session) {
        chat.setText(message);
      } else {
        chat.send(message);
      }
    } catch (error) {
      endSession(session, () =>
        toast.error(messageOf(error, 'Voice input failed.')),
      );
    }
  }, [endSession]);

  const listen = React.useCallback(async () => {
    const session = currentVoiceSession();
    try {
      await startRecording((verdict) => {
        if (verdict === 'silence') {
          sendWhatWasSaid();
          return;
        }
        endSession(session, () =>
          toast.info('Nothing was heard. The voice conversation has ended.'),
        );
      });
    } catch (error) {
      endSession(session, () =>
        toast.error(messageOf(error, 'Voice input failed.')),
      );
    }
  }, [sendWhatWasSaid, endSession]);

  // A hidden chat does not listen: voice mode ends with it hidden (the AI
  // workspace shows its settings or plugins).
  React.useEffect(() => {
    if (isOn && isHidden) setVoiceMode(false, conversationId);
  }, [isOn, isHidden, conversationId]);

  // The microphone opens when voice mode goes on for this chat (by the
  // button or by /voice), and voice mode ends when the chat goes away.
  React.useEffect(() => {
    if (!isOn || isHidden) return undefined;
    listen();
    return () => {
      if (isVoiceModeOnFor(conversationId)) setVoiceMode(false);
    };
  }, [isOn, isHidden, conversationId, listen]);

  // The assistant starts to answer, to what was said or to what was typed
  // meanwhile: nobody is listened to until that answer was read.
  React.useEffect(() => {
    if (!isOn || !disabled) return;
    cancelRecording();
    stopSpeaking();
    expectAnswer(conversationId, () => {
      if (!latest.current.disabled) listen();
    });
  }, [isOn, disabled, conversationId, listen]);

  // Nothing is going on although voice mode is on: the answer failed or its
  // reading was stopped. The button then goes on with the conversation.
  const isPaused = isOn && phase === 'idle';
  const status = isOn && !disabled ? CONVERSATION_STATUS[phase] : undefined;

  const renderButton = () => {
    if (!capabilities?.transcribe) return sendButton;
    if (!isEmpty || disabled) {
      if (!isOn) return sendButton;
      // Typed something, or the answer is coming, while voice mode is on:
      // Send (or Stop) is there, and voice mode can still be ended.
      return (
        <>
          <Tooltip
            title="End the voice conversation"
            placement="top"
            arrow
            disableInteractive
          >
            <IconButton
              size="small"
              aria-label="End the voice conversation"
              onClick={() => setVoiceMode(false, conversationId)}
              sx={{ width: 24, height: 24 }}
            >
              <CloseIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
          {sendButton}
        </>
      );
    }

    let title = 'Start a voice conversation';
    if (isOn) title = 'End the voice conversation';
    if (isPaused) title = 'Continue the voice conversation';
    const handleClick = () => {
      if (isPaused) listen();
      else setVoiceMode(!isOn, conversationId);
    };
    // Live: the button widens into a pill with the waves moving in it.
    const isLive = isOn && !isPaused;
    return (
      <Tooltip title={title} placement="top" arrow disableInteractive>
        <span>
          <IconButton
            size="small"
            aria-label={title}
            // The microphone next to it is in use.
            disabled={!isOn && isMicrophoneBusy(phase)}
            onClick={handleClick}
            sx={{
              bgcolor: 'primary.main',
              color: 'primary.contrastText',
              width: isLive ? size + LIVE_EXTRA_WIDTH_PX : size,
              height: size,
              p: 0,
              borderRadius: `${size / 2}px`,
              transition: 'width 0.3s ease, background-color 0.15s ease',
              ...(isLive && {
                justifyContent: 'space-between',
                pl: 1.25,
                pr: 0.5,
              }),
              '&:hover': { bgcolor: 'primary.dark' },
              '&:disabled': {
                bgcolor: 'action.disabledBackground',
                color: 'action.disabled',
              },
            }}
          >
            {isLive ? (
              <>
                <ConversationWaves isSpeaking={phase === 'speaking'} />
                <Box
                  component="span"
                  sx={(theme) => ({
                    width: size - 8,
                    height: size - 8,
                    borderRadius: '50%',
                    display: 'grid',
                    placeItems: 'center',
                    bgcolor: alpha(theme.palette.common.black, 0.2),
                  })}
                >
                  <CloseIcon sx={{ fontSize: 14 }} />
                </Box>
              </>
            ) : (
              <GraphicEqIcon fontSize="small" />
            )}
          </IconButton>
        </span>
      </Tooltip>
    );
  };

  return (
    <>
      {status && (
        <Typography
          variant="caption"
          color="text.secondary"
          role="status"
          noWrap
        >
          {status}
        </Typography>
      )}
      {renderButton()}
    </>
  );
};

/**
 * Under an assistant message: reads it aloud, or stops reading it. In
 * voice mode the answer to a dictated message is read without a click.
 */
export const ReadAloudButton: React.FC<ChatMessageActionProps> = ({
  messageId,
  content,
  conversationId,
  isStreaming,
}) => {
  const { phase, speakingMessageId } = useVoiceState();
  const isSpeaking = phase === 'speaking' && speakingMessageId === messageId;

  React.useEffect(() => {
    noteAssistantMessage(conversationId, messageId, content, isStreaming);
  }, [conversationId, messageId, content, isStreaming]);

  const handleClick = () => {
    if (isSpeaking) {
      stopSpeaking();
      return;
    }
    speakMessage(messageId, content).catch((error) =>
      toast.error(messageOf(error, 'The message could not be read aloud.')),
    );
  };

  const title = isSpeaking ? 'Stop reading' : 'Read aloud';
  return (
    <Tooltip title={title}>
      <IconButton
        size="small"
        aria-label={title}
        aria-pressed={isSpeaking}
        onClick={handleClick}
        sx={{ width: 20, height: 20 }}
      >
        {isSpeaking ? (
          <StopIcon sx={{ fontSize: 12 }} />
        ) : (
          <VolumeUpIcon sx={{ fontSize: 12 }} />
        )}
      </IconButton>
    </Tooltip>
  );
};
