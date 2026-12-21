import React from 'react';
import { Box, CircularProgress, Collapse, Typography } from '@mui/material';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import type {
  StreamContentPart,
  ToolCallContentPart,
  ToolCallState,
} from '../../hooks/useAgentStream';
import { toolsetSwitchedOnBy } from '../../../shared/toolResult';
import {
  ToolCallRow,
  isFailedToolCall,
  toolCallSummaryOf,
} from './ToolCallRow';
import { useChatLook } from './chatLook';
import {
  findToolWidget,
  useChatContext,
  useChatToolCallRenderers,
  useChatToolWidgets,
} from './contributions';

/** A text of an answer, or the tool calls made between two texts. */
export type AnswerSegment =
  | { type: 'text'; key: string; text: string }
  | { type: 'tool-calls'; key: string; calls: ToolCallContentPart[] };

/** Splits an answer into its texts and the tool calls between them. */
export const segmentsOfAnswer = (
  parts: ReadonlyArray<StreamContentPart>,
): AnswerSegment[] => {
  const segments: AnswerSegment[] = [];
  parts.forEach((part, index) => {
    if (part.type === 'text') {
      if (part.text.trim()) {
        segments.push({ type: 'text', key: `text-${index}`, text: part.text });
      }
      return;
    }
    const last = segments[segments.length - 1];
    if (last?.type === 'tool-calls') last.calls.push(part);
    else {
      segments.push({
        type: 'tool-calls',
        key: `calls-${part.toolCallId}`,
        calls: [part],
      });
    }
  });
  return segments;
};

interface FoldedToolCallsProps {
  calls: ReadonlyArray<ToolCallState>;
  isActive: boolean;
}

/** "Used 4 tools": one line that opens to a row for each call. */
const FoldedToolCalls: React.FC<FoldedToolCallsProps> = ({
  calls,
  isActive,
}) => {
  const isWorkspaceLook = useChatLook() === 'workspace';
  const renderers = useChatToolCallRenderers();
  const [expanded, setExpanded] = React.useState(false);

  const isRunning = isActive || calls.some((call) => call.status === 'running');
  const failedCount = calls.filter(isFailedToolCall).length;
  // A call that only switched its tool set on did not run: no check for it.
  const someCallRan = calls.some((call) => !toolsetSwitchedOnBy(call.result));
  const latest = toolCallSummaryOf(renderers, calls[calls.length - 1]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column' }}>
      <Box
        component="button"
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((current) => !current)}
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.75,
          width: '100%',
          m: 0,
          border: 0,
          font: 'inherit',
          textAlign: 'left',
          color: 'text.primary',
          bgcolor: 'transparent',
          cursor: 'pointer',
          borderRadius: isWorkspaceLook ? 2 : 0.5,
          px: isWorkspaceLook ? 1 : 0.5,
          py: isWorkspaceLook ? 0.5 : 0.25,
          '&:hover': { bgcolor: 'action.hover' },
          '&:focus-visible': {
            outline: '2px solid',
            outlineColor: 'primary.main',
            outlineOffset: -2,
          },
        }}
      >
        {expanded ? (
          <KeyboardArrowDownIcon
            fontSize="small"
            sx={{ opacity: 0.5, ml: -0.5 }}
          />
        ) : (
          <KeyboardArrowRightIcon
            fontSize="small"
            sx={{ opacity: 0.5, ml: -0.5 }}
          />
        )}
        <Typography
          component="span"
          variant="body2"
          noWrap
          sx={{ flex: 1, minWidth: 0 }}
        >
          {isRunning ? (
            <>
              {latest.label}
              {latest.suffix} · {calls.length} tools
            </>
          ) : (
            `Used ${calls.length} tools`
          )}
          {failedCount > 0 && (
            <Box component="span" sx={{ color: 'error.main' }}>
              {` · ${failedCount} failed`}
            </Box>
          )}
        </Typography>
        {isRunning && (
          <CircularProgress size={12} color="inherit" sx={{ opacity: 0.7 }} />
        )}
        {!isRunning && failedCount === 0 && someCallRan && (
          <CheckCircleOutlineIcon
            sx={{ width: 14, height: 14, color: 'success.main' }}
          />
        )}
      </Box>
      <Collapse in={expanded} mountOnEnter>
        <Box sx={{ pl: 2.5 }}>
          {calls.map((call) => (
            <ToolCallRow key={call.id} toolCall={call} />
          ))}
        </Box>
      </Collapse>
    </Box>
  );
};

interface ChatToolCallGroupProps {
  /** The calls made one after another, without a text in between. */
  calls: ReadonlyArray<ToolCallState>;
  /** The assistant is working and these are its latest calls. */
  isActive?: boolean;
}

/**
 * The tool calls between two texts of an answer, folded into one line. A
 * single call keeps its own row, and so does a call that shows a card (a
 * query with its rows, a notebook cell): its result stays in sight.
 */
export const ChatToolCallGroup: React.FC<ChatToolCallGroupProps> = ({
  calls,
  isActive = false,
}) => {
  const context = useChatContext();
  const widgets = useChatToolWidgets();

  const runs: ToolCallState[][] = [];
  let isRunOpen = false;
  calls.forEach((call) => {
    const hasCard = Boolean(findToolWidget(widgets, call.toolName, context));
    if (isRunOpen && !hasCard) runs[runs.length - 1].push(call);
    else runs.push([call]);
    isRunOpen = !hasCard;
  });

  return (
    <>
      {runs.map((run, index) =>
        run.length === 1 ? (
          <ToolCallRow key={run[0].id} toolCall={run[0]} />
        ) : (
          <FoldedToolCalls
            key={`folded-${run[0].id}`}
            calls={run}
            isActive={isActive && index === runs.length - 1}
          />
        ),
      )}
    </>
  );
};
