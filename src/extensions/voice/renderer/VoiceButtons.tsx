import React from 'react';
import { CircularProgress, IconButton, Tooltip } from '@mui/material';
import MicIcon from '@mui/icons-material/Mic';
import StopIcon from '@mui/icons-material/Stop';
import VolumeUpIcon from '@mui/icons-material/VolumeUp';
import RecordVoiceOverIcon from '@mui/icons-material/RecordVoiceOver';
import { toast } from 'react-toastify';
import type {
  ChatContext,
  ChatInputActionProps,
  ChatMessageActionProps,
} from '../../../extensionApi/renderer';
import {
  cancelRecording,
  expectAnswer,
  finishRecording,
  getVoiceState,
  noteAssistantMessage,
  refreshCapabilities,
  setVoiceMode,
  speakMessage,
  startRecording,
  stopSpeaking,
  useVoiceState,
} from './voice';

const messageOf = (error: unknown, fallback: string): string =>
  (error instanceof Error ? error.message : String(error ?? '')).replace(
    /^Error invoking remote method '[^']+': (?:\w*Error: )?/,
    '',
  ) || fallback;

/**
 * The microphone next to Send. One click starts the recording. It ends by
 * itself when the speaker stops talking, and what was said is sent to the
 * assistant. A click ends it by hand: the words then go into the message
 * input (or, in voice mode, to the assistant as well). In voice mode the
 * microphone opens again once the answer was read aloud. Shown when an AI
 * provider can transcribe.
 */
export const DictateButton: React.FC<ChatInputActionProps> = (props) => {
  const { disabled } = props;
  const { phase, voiceMode, capabilities } = useVoiceState();
  // What the chat is like when a recording ends, not when it started.
  const latest = React.useRef(props);
  latest.current = props;
  const mounted = React.useRef(false);
  // True while the recording that runs was started by this button.
  const ownsRecording = React.useRef(false);

  // The providers may have changed since the last chat was opened.
  React.useEffect(() => {
    refreshCapabilities().catch(() => undefined);
  }, []);

  // A chat that goes away takes its open microphone with it.
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (ownsRecording.current) {
        ownsRecording.current = false;
        cancelRecording();
      }
    };
  }, []);

  // `start` and `finish` call each other (the microphone opens again after
  // an answer), so they are reached through a ref.
  const startRef = React.useRef<() => Promise<void>>(async () => undefined);

  const finish = React.useCallback(async (stoppedTalking: boolean) => {
    try {
      const words = await finishRecording();
      ownsRecording.current = false;
      const chat = latest.current;
      if (!words) {
        toast.info('Nothing was heard.');
        return;
      }
      const message = [chat.text.trim(), words].filter(Boolean).join(' ');
      const inVoiceMode = getVoiceState().voiceMode;
      // Ending by hand outside voice mode leaves the words to be edited.
      if ((stoppedTalking || inVoiceMode) && !chat.disabled) {
        if (inVoiceMode) {
          expectAnswer(chat.conversationId, () => {
            if (
              mounted.current &&
              !latest.current.disabled &&
              getVoiceState().phase === 'idle'
            ) {
              startRef.current().catch(() => undefined);
            }
          });
        }
        chat.send(message);
      } else {
        chat.setText(message);
      }
    } catch (error) {
      ownsRecording.current = false;
      toast.error(messageOf(error, 'Voice input failed.'));
    }
  }, []);

  const start = React.useCallback(async () => {
    try {
      await startRecording(() => {
        finish(true).catch(() => undefined);
      });
      ownsRecording.current = true;
      // The chat went away while the microphone was being opened.
      if (!mounted.current) {
        ownsRecording.current = false;
        cancelRecording();
      }
    } catch (error) {
      toast.error(messageOf(error, 'Voice input failed.'));
    }
  }, [finish]);
  startRef.current = start;

  if (!capabilities?.transcribe) return null;

  const isRecording = phase === 'recording';
  const isTranscribing = phase === 'transcribing';

  const handleClick = () => {
    if (isRecording) finish(false).catch(() => undefined);
    else start().catch(() => undefined);
  };

  let title = voiceMode
    ? 'Talk (sent when you stop talking)'
    : 'Dictate (sent when you stop talking)';
  if (isRecording) {
    title = voiceMode
      ? 'Stop and send'
      : 'Stop dictating (keeps the words in the input)';
  }
  if (isTranscribing) title = 'Transcribing…';

  return (
    <Tooltip title={title}>
      <span>
        <IconButton
          size="small"
          aria-label={title}
          aria-pressed={isRecording}
          color={isRecording ? 'error' : 'default'}
          // Ending a recording is always possible; starting one needs a
          // chat that takes input.
          disabled={isTranscribing || (disabled && !isRecording)}
          onClick={handleClick}
          sx={{ width: 24, height: 24 }}
        >
          {isTranscribing && <CircularProgress size={14} color="inherit" />}
          {isRecording && <StopIcon sx={{ fontSize: 16 }} />}
          {!isTranscribing && !isRecording && <MicIcon sx={{ fontSize: 16 }} />}
        </IconButton>
      </span>
    </Tooltip>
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

/** In the chat header: voice mode on and off. */
export const VoiceModeButton: React.FC<ChatContext> = () => {
  const { voiceMode, capabilities } = useVoiceState();
  if (!capabilities?.transcribe) return null;
  const title = voiceMode
    ? 'Voice mode is on: what you say is sent, the answer is read aloud, then the microphone opens again'
    : 'Voice mode';
  return (
    <Tooltip title={title}>
      <IconButton
        size="small"
        aria-label="Voice mode"
        aria-pressed={voiceMode}
        color={voiceMode ? 'primary' : 'default'}
        onClick={() => setVoiceMode(!voiceMode)}
        sx={{ width: 24, height: 24, padding: 0.25 }}
      >
        <RecordVoiceOverIcon sx={{ fontSize: '0.875rem' }} />
      </IconButton>
    </Tooltip>
  );
};
