import React from 'react';
import { Box } from '@mui/material';
import type { SystemStyleObject } from '@mui/system';
import type { Theme } from '@mui/material/styles';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import { FileTypeBadge } from '../../utils/fileTypeIcon';
import { path } from '../../lib/path';
import type { ChatToolCall, ChatToolCallRenderer } from './contributions/types';
import { fileWriteToolChange } from './toolFileChanges';

/**
 * The pieces the display of a tool call is built from. Studio's own tool
 * renderers use them, and extensions get them from `@rosetta/studio-api`
 * for the renderers they add with `api.ai.chat.renderers.addToolCall`.
 */

/** The label of a call for what it is doing now: running, done or failed. */
export const toolCallLabel = (
  call: Pick<ChatToolCall, 'status'>,
  labels: { done: string; error: string; running: string },
): string => {
  if (call.status === 'error') return labels.error;
  if (call.status === 'done') return labels.done;
  return labels.running;
};

type ChatToolCodeProps = {
  code: string;
  /** Language of the block; `text` when left out. */
  language?: string;
  /** Colors the code by its language. */
  highlight?: boolean;
  /** Styles of the `<pre>` box (a height limit, a terminal look). */
  preSx?: SystemStyleObject<Theme>;
};

/** A block of code or output inside an opened tool call. */
export const ChatToolCode: React.FC<ChatToolCodeProps> = ({
  code,
  language = 'text',
  highlight = false,
  preSx,
}) => (
  <Box
    sx={{
      '& pre': {
        m: 0,
        p: 1,
        borderRadius: 1,
        bgcolor: 'background.default',
        ...preSx,
      },
    }}
  >
    {highlight ? (
      <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>
        {`\`\`\`${language}\n${code}\n\`\`\``}
      </Markdown>
    ) : (
      <Markdown>{`\`\`\`${language}\n${code}\n\`\`\``}</Markdown>
    )}
  </Box>
);

/** The "Completed in 12ms" line under a result. */
export const ChatToolDuration: React.FC<{
  verb: string;
  durationMs: unknown;
}> = ({ verb, durationMs }) =>
  durationMs ? (
    <Box sx={{ fontSize: '0.7rem', opacity: 0.6, mt: 0.5 }}>
      {verb} in {String(durationMs)}ms
    </Box>
  ) : null;

type ToolDisplay = Pick<
  ChatToolCallRenderer,
  'kind' | 'summary' | 'renderArguments' | 'renderResult' | 'fileChange'
>;

const fileNameOf = (call: ChatToolCall): string => {
  const filePath = (call.args.filePath || call.args.path || '') as string;
  return path.basename(filePath) || 'file';
};

/**
 * How a tool that reads one project file shows (`readFile` and tools with
 * the same arguments and result): spread into a tool call renderer.
 */
export const fileReadToolDisplay: ToolDisplay = {
  kind: 'read',
  summary: (call) => {
    const filename = fileNameOf(call);
    return {
      icon: <FileTypeBadge filename={filename} />,
      label: `Analyzed ${filename}`,
    };
  },
  renderArguments: (call) => (
    <Box>File: {(call.args.filePath || call.args.path) as string}</Box>
  ),
  renderResult: (call) => {
    const result = call.result as any;
    if (!result.content) return undefined;
    return (
      <ChatToolCode
        code={result.content}
        language="sql"
        highlight
        preSx={{ overflowX: 'auto', maxHeight: 300, fontSize: '0.8rem' }}
      />
    );
  },
};

/**
 * How a tool that writes one project file shows (`writeFile` and tools with
 * the same arguments and result): spread into a tool call renderer.
 */
export const fileWriteToolDisplay: ToolDisplay = {
  kind: 'write',
  summary: (call) => {
    const filename = fileNameOf(call);
    const result = call.result as any;
    let suffix: React.ReactNode = null;
    // Line counts of the edit, once the tool reports them.
    if (call.status === 'done' && result && typeof result === 'object') {
      if (
        result.linesAdded !== undefined &&
        result.linesRemoved !== undefined
      ) {
        suffix = (
          <Box
            sx={{
              display: 'inline-flex',
              gap: 0.5,
              ml: 0.5,
              fontSize: '0.75rem',
            }}
          >
            {result.linesAdded > 0 && (
              <Box sx={{ color: 'success.main' }}>+{result.linesAdded}</Box>
            )}
            {result.linesRemoved > 0 && (
              <Box sx={{ color: 'error.main' }}>-{result.linesRemoved}</Box>
            )}
          </Box>
        );
      }
    } else if (call.status === 'running') {
      suffix = (
        <Box
          sx={{
            display: 'inline-flex',
            gap: 0.5,
            ml: 0.5,
            fontSize: '0.75rem',
            opacity: 0.5,
          }}
        >
          <Box sx={{ color: 'success.main' }}>+?</Box>
          <Box sx={{ color: 'error.main' }}>-?</Box>
        </Box>
      );
    }
    return {
      icon: <FileTypeBadge filename={filename} />,
      label: `Edited ${filename}`,
      suffix,
    };
  },
  renderArguments: (call) => (
    <Box>
      <Box>File: {(call.args.filePath || call.args.path) as string}</Box>
      {call.args.content ? (
        <ChatToolCode
          code={String(call.args.content)}
          language="sql"
          highlight
          preSx={{ mt: 1, overflowX: 'auto', maxHeight: 200 }}
        />
      ) : null}
    </Box>
  ),
  renderResult: (call) => {
    const result = call.result as any;
    if (!(result.success || result.bytesWritten !== undefined)) {
      return undefined;
    }
    return (
      <Box>
        File saved successfully
        {result.bytesWritten !== undefined &&
          ` (${result.bytesWritten} bytes written)`}
        .
      </Box>
    );
  },
  fileChange: fileWriteToolChange,
};
