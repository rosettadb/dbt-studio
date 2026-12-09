import React from 'react';
import * as monaco from 'monaco-editor';
import { buildModelUri } from '../../../../extensionApi/studio/monacoUri';
import {
  parseSqlEditorStatements,
  type ParsedStatement,
} from '../../../../extensionApi/studio/sqlStatements';
import './sqlRunArrows.css';

/** Splits editor text into statements, as the picked connection does. */
export type ParseStatements = typeof parseSqlEditorStatements;

/** The code editor that shows this project file, once it is on screen. */
export const findEditorOfFile = (
  projectId: string,
  filePath: string,
): monaco.editor.ICodeEditor | undefined => {
  const uri = buildModelUri(projectId, filePath).toString();
  return monaco.editor
    .getEditors()
    .find((editor) => editor.getModel()?.uri.toString() === uri);
};

/**
 * The selection, else the statement under the cursor, else the whole text.
 * When two statements share the cursor's line (select 1; select 2;), the
 * last one that starts at or before the cursor.
 */
export const sqlAtCursor = (
  editor: monaco.editor.ICodeEditor,
  parseStatements: ParseStatements = parseSqlEditorStatements,
): string => {
  const model = editor.getModel();
  if (!model) return '';
  const selection = editor.getSelection();
  if (selection && !selection.isEmpty()) {
    return model.getValueInRange(selection);
  }
  const cursor = editor.getPosition();
  const cursorLine = cursor?.lineNumber ?? 1;
  const cursorColumn = cursor?.column ?? 1;
  const onCursorLine = parseStatements(model).filter(
    (s) => s.startLine <= cursorLine && s.endLine >= cursorLine,
  );
  const statement =
    onCursorLine
      .filter((s) => s.startLine < cursorLine || s.startColumn <= cursorColumn)
      .pop() ?? onCursorLine[0];
  return statement?.text ?? model.getValue();
};

// Draws the arrows on one editor and runs a statement when its arrow is
// clicked. Returns what undoes it.
const attachRunArrows = (
  editor: monaco.editor.ICodeEditor,
  parseStatements: ParseStatements,
  onRun: (sql: string) => void,
): (() => void) => {
  const model = editor.getModel();
  if (!model) return () => {};
  const hadGlyphMargin = editor.getOption(
    monaco.editor.EditorOption.glyphMargin,
  );
  editor.updateOptions({ glyphMargin: true });

  let statements: ParsedStatement[] = [];
  const arrows = editor.createDecorationsCollection();
  const refreshArrows = () => {
    statements = parseStatements(model);
    arrows.set(
      statements.map((statement) => ({
        range: new monaco.Range(statement.startLine, 1, statement.startLine, 1),
        options: {
          glyphMarginClassName: 'dbt-sql-run-glyph',
          glyphMarginHoverMessage: { value: '▶ Run this statement' },
          // Own lane: git change markers sit in the left lane, and Monaco
          // merges glyphs of one lane, which hid the arrow on changed lines.
          glyphMargin: { position: monaco.editor.GlyphMarginLane.Right },
        },
      })),
    );
  };
  refreshArrows();

  const contentListener = model.onDidChangeContent(refreshArrows);
  const mouseListener = editor.onMouseDown((event) => {
    // Only the arrows' lane: a click on a git change marker must not run.
    if (
      event.target.type !== monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN ||
      event.target.detail.glyphMarginLane !==
        monaco.editor.GlyphMarginLane.Right
    ) {
      return;
    }
    const statement = statements.find(
      (s) => s.startLine === event.target.position?.lineNumber,
    );
    if (statement) onRun(statement.text);
  });
  // A closed editor has nothing left to undo
  let isEditorDisposed = false;
  const disposeListener = editor.onDidDispose(() => {
    isEditorDisposed = true;
  });

  return () => {
    disposeListener.dispose();
    contentListener.dispose();
    mouseListener.dispose();
    if (isEditorDisposed) return;
    arrows.clear();
    editor.updateOptions({ glyphMargin: hadGlyphMargin });
  };
};

/**
 * Green run arrows in the gutter of the editor showing `filePath`, one per
 * statement. Studio's editor is not handed to the file view, so it is found
 * among Monaco's editors by the file's model address, and found again when
 * an editor is created or switches to another file.
 */
export const useSqlRunArrows = ({
  projectId,
  filePath,
  enabled,
  parseStatements = parseSqlEditorStatements,
  onRun,
}: {
  projectId: string;
  filePath?: string;
  enabled: boolean;
  /** Redraws the arrows when it changes, as when the connection changes. */
  parseStatements?: ParseStatements;
  onRun: (sql: string) => void;
}) => {
  const onRunRef = React.useRef(onRun);
  onRunRef.current = onRun;

  React.useEffect(() => {
    if (!enabled || !filePath) return undefined;
    let disposed = false;
    let detach: (() => void) | undefined;
    const watchers: monaco.IDisposable[] = [];

    const sync = () => {
      if (disposed) return;
      detach?.();
      detach = undefined;
      const editor = findEditorOfFile(projectId, filePath);
      if (editor) {
        detach = attachRunArrows(editor, parseStatements, (sql) =>
          onRunRef.current(sql),
        );
      }
    };
    const watch = (editor: monaco.editor.ICodeEditor) => {
      watchers.push(editor.onDidChangeModel(sync));
    };

    monaco.editor.getEditors().forEach(watch);
    watchers.push(
      monaco.editor.onDidCreateEditor((editor) => {
        watch(editor);
        // Its model is set right after it is created
        setTimeout(sync);
      }),
    );
    sync();

    return () => {
      disposed = true;
      watchers.forEach((watcher) => watcher.dispose());
      detach?.();
    };
  }, [projectId, filePath, enabled, parseStatements]);
};
