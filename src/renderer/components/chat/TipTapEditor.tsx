import React from 'react';
import { Box } from '@mui/material';
import { styled } from '@mui/material/styles';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { useChatLook } from './chatLook';

// `plain` is the editor of the AI workspace: the rounded card around the
// whole input is its frame, so the editor itself has none.
const EditorContainer = styled('div', {
  shouldForwardProp: (prop) => prop !== 'plain',
})<{ plain?: boolean }>(({ theme, plain }) => ({
  position: 'relative',
  border: plain ? 'none' : `1px solid ${theme.palette.divider}`,
  borderRadius: theme.shape.borderRadius * 1.25,
  // One line of plain text is as tall as the buttons next to it.
  padding: plain ? '7.5px 8px' : theme.spacing(1, 1.25),
  minHeight: plain ? 36 : 64,
  maxHeight: '100%',
  overflowY: 'auto',
  backgroundColor: plain ? 'transparent' : theme.palette.background.paper,
  '& .ProseMirror': {
    outline: 'none',
    background: 'transparent',
    color: theme.palette.text.primary,
    fontFamily: theme.typography.fontFamily,
    fontSize: (plain ? '14px' : '13px') as any,
    lineHeight: plain ? 1.5 : 1.4,
    '& p': {
      margin: 0,
    },
  },
}));

interface TipTapEditorProps {
  value?: string;
  onChange?: (content: string) => void;
  placeholder?: string;
  disabled?: boolean;
  onSubmit?: () => void; // Enter to send (Shift+Enter for newline)
  /**
   * Sees every key before the editor does. Returning true takes the key:
   * the editor does nothing with it and Enter does not send (the open
   * command menu uses the arrows, Enter, Tab and Escape).
   */
  onKeyDown?: (event: KeyboardEvent) => boolean;
  /**
   * Counts up when the editor should take the focus, with the caret at the
   * end of its text: after text was put in from outside by something that
   * had the focus itself (dictation).
   */
  focusRequest?: number;
}

// Pasted line breaks are stored as "\n" inside the text (see handlePaste).
// Parse HTML coming back in through `value` with whitespace preserved, or
// those line breaks would collapse into spaces.
const VALUE_PARSE_OPTIONS = { preserveWhitespace: 'full' } as const;

export const TipTapEditor: React.FC<TipTapEditorProps> = ({
  value,
  onChange,
  placeholder,
  disabled,
  onSubmit,
  onKeyDown,
  focusRequest,
}) => {
  const plain = useChatLook() === 'workspace';
  const [focused, setFocused] = React.useState(false);
  // Whether the editor has no text. Kept as state: the editor changes its
  // content without rendering this component again, and the placeholder
  // must follow text that is set while the focus is elsewhere.
  const [isEmpty, setIsEmpty] = React.useState(!value);
  // The editor keeps the props it was created with; the newest `onKeyDown`
  // is read through a ref.
  const onKeyDownRef = React.useRef(onKeyDown);
  onKeyDownRef.current = onKeyDown;
  // True while a key that `onKeyDown` took travels on to handleKeyDown.
  const keyTakenRef = React.useRef(false);
  const tiptapEditor = useEditor({
    extensions: [StarterKit],
    content: value || '',
    parseOptions: VALUE_PARSE_OPTIONS,
    editable: !disabled,
    editorProps: {
      handleKeyDown: (_view, event) => {
        keyTakenRef.current = onKeyDownRef.current?.(event) === true;
        return keyTakenRef.current;
      },
      // Paste as plain text (strip formatting). This has to run inside
      // ProseMirror's own paste handling: a React onPaste on EditorContent
      // fires after ProseMirror has already inserted the clipboard content,
      // so the text ended up in the input twice (#634).
      handlePaste: (view, event) => {
        const text = event.clipboardData?.getData('text/plain');
        if (!text) return false;
        // insertText keeps the text literal (no HTML parsing), replaces the
        // selection and leaves the caret after the pasted text; scrollIntoView
        // keeps that caret visible in the scrollable input.
        view.dispatch(
          view.state.tr
            .insertText(text.replace(/\r\n?/g, '\n'))
            .scrollIntoView(),
        );
        return true;
      },
    },
    onCreate: ({ editor }) => {
      setIsEmpty(!editor.getText());
    },
    onUpdate: ({ editor }) => {
      setIsEmpty(!editor.getText());
      onChange?.(editor.getHTML());
    },
  });

  React.useEffect(() => {
    if (
      tiptapEditor &&
      value !== undefined &&
      value !== tiptapEditor.getHTML()
    ) {
      const wasFocused = tiptapEditor.isFocused;
      tiptapEditor.commands.setContent(value, {
        parseOptions: VALUE_PARSE_OPTIONS,
      });
      setIsEmpty(!tiptapEditor.getText());
      // Text set from outside (a picked command) is typed on at its end.
      if (wasFocused && value) tiptapEditor.commands.focus('end');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  // After the effect above, so the caret lands behind text set in the same
  // render.
  const handledFocusRequestRef = React.useRef(focusRequest);
  React.useEffect(() => {
    if (handledFocusRequestRef.current === focusRequest) return;
    handledFocusRequestRef.current = focusRequest;
    if (!disabled) tiptapEditor?.commands.focus('end');
  }, [focusRequest, disabled, tiptapEditor]);

  // Enter to send, Shift+Enter newline
  // Use EditorContent onKeyDown for reliability instead of DOM listener
  const handleKeyDown = React.useCallback(
    (e: React.KeyboardEvent) => {
      if (disabled) return;
      if (keyTakenRef.current) {
        keyTakenRef.current = false;
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const text = tiptapEditor?.getText() || '';
        if (text.trim()) {
          onSubmit?.();
          // Keep focus after parent clears value
          setTimeout(() => tiptapEditor?.commands.focus('end'), 0);
        }
      }
      // StarterKit already maps Shift+Enter to hardBreak
    },
    [disabled, tiptapEditor, onSubmit],
  );

  // Auto-focus on mount (when enabled)
  React.useEffect(() => {
    if (!disabled) {
      tiptapEditor?.commands.focus('end');
    }
  }, [tiptapEditor, disabled]);
  return (
    <EditorContainer plain={plain}>
      <EditorContent
        editor={tiptapEditor}
        onKeyDown={handleKeyDown}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      />
      {placeholder && isEmpty && !focused && (
        <Box
          sx={(theme) => ({
            position: 'absolute',
            // match container vertical and horizontal padding
            top: plain ? '7.5px' : theme.spacing(1),
            left: theme.spacing(plain ? 1 : 1.25),
            color: 'text.disabled',
            pointerEvents: 'none',
            backgroundColor: plain
              ? 'transparent'
              : theme.palette.background.paper,
            ...(plain ? { fontSize: 14, lineHeight: 1.5 } : null),
          })}
        >
          {placeholder}
        </Box>
      )}
    </EditorContainer>
  );
};
