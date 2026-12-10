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
  expectAnswer,
  finishRecording,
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
 * The microphone next to Send. One click starts the recording, the next
 * one ends it; the words go into the message input, or straight to the
 * assistant in voice mode. Shown when an AI provider can transcribe.
 */
export const DictateButton: React.FC<ChatInputActionProps> = ({
  text,
  setText,
  send,
  disabled,
  conversationId,
}) => {
  const { phase, voiceMode, capabilities } = useVoiceState();

  // The providers may have changed since the last chat was opened.
  React.useEffect(() => {
    refreshCapabilities().catch(() => undefined);
  }, []);

  if (!capabilities?.transcribe) return null;

  const isRecording = phase === 'recording';
  const isTranscribing = phase === 'transcribing';

  const handleClick = async () => {
    try {
      if (!isRecording) {
        await startRecording();
        return;
      }
      const words = await finishRecording();
      if (!words) {
        toast.info('Nothing was heard.');
        return;
      }
      if (voiceMode && !disabled) {
        expectAnswer(conversationId);
        send(words);
      } else {
        setText([text.trim(), words].filter(Boolean).join(' '));
      }
    } catch (error) {
      toast.error(messageOf(error, 'Voice input failed.'));
    }
  };

  let title = voiceMode ? 'Talk (sent when you stop)' : 'Dictate';
  if (isRecording) title = voiceMode ? 'Stop and send' : 'Stop dictating';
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
    ? 'Voice mode is on: what you say is sent, the answer is read aloud'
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
