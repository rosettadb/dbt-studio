import React from 'react';
import { Box } from '@mui/material';
import {
  findToolWidget,
  useChatContext,
  useChatToolWidgets,
  type ChatToolCall,
} from './contributions';

/**
 * A widget that throws shows nothing: the call above it still says what
 * happened, and the rest of the conversation stays.
 */
class WidgetBoundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    // eslint-disable-next-line no-console
    console.error('[Chat] A tool widget failed to render:', error);
  }

  render() {
    const { failed } = this.state;
    const { children } = this.props;
    return failed ? null : children;
  }
}

/** The widget of a finished tool call in this chat, when there is one. */
export const ChatToolWidgetSlot: React.FC<{ call: ChatToolCall }> = ({
  call,
}) => {
  const context = useChatContext();
  const widget = findToolWidget(useChatToolWidgets(), call.toolName, context);
  if (!widget) return null;
  return (
    <Box
      data-testid={`chat-tool-widget-${widget.id}`}
      sx={{
        ml: 2.5,
        mt: 0.5,
        mb: 1,
        minWidth: 0,
        '&:empty': { display: 'none' },
      }}
    >
      <WidgetBoundary>
        {/* eslint-disable-next-line react/jsx-props-no-spreading */}
        <widget.Component {...context} call={call} />
      </WidgetBoundary>
    </Box>
  );
};
