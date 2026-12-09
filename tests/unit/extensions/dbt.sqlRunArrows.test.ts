import { act, renderHook } from '@testing-library/react';
import { buildModelUri } from '../../../src/extensionApi/studio/monacoUri';
import { useSqlRunArrows } from '../../../src/extensions/dbt/renderer/run/useSqlRunArrows';
import { sqlFileKindOf } from '../../../src/extensions/dbt/renderer/run/sqlFileKind';

// --- a stand-in Monaco: the editors on screen and what was drawn on them ---

type Listener<T = any> = (event: T) => void;
const RIGHT_LANE = 2;
const LEFT_LANE = 1;
const GUTTER_GLYPH_MARGIN = 2;
const CONTENT_TEXT = 6;

// The fake editors defined below
let mockEditors: any[] = [];
let mockCreateListeners: Listener[] = [];

jest.mock('monaco-editor', () => ({
  editor: {
    getEditors: () => mockEditors,
    onDidCreateEditor: (listener: Listener) => {
      mockCreateListeners.push(listener);
      return {
        dispose: () => {
          mockCreateListeners = mockCreateListeners.filter(
            (l) => l !== listener,
          );
        },
      };
    },
    EditorOption: { glyphMargin: 57 },
    GlyphMarginLane: { Left: 1, Right: 2 },
    MouseTargetType: { GUTTER_GLYPH_MARGIN: 2, CONTENT_TEXT: 6 },
  },
  Range: function Range(
    this: Record<string, number>,
    startLineNumber: number,
    startColumn: number,
    endLineNumber: number,
    endColumn: number,
  ) {
    Object.assign(this, {
      startLineNumber,
      startColumn,
      endLineNumber,
      endColumn,
    });
  },
  Uri: {
    from: ({ scheme, authority, path }: Record<string, string>) => ({
      toString: () => `${scheme}://${authority}${path}`,
    }),
  },
}));

const listeners = <T>() => {
  let list: Listener<T>[] = [];
  return {
    add: (listener: Listener<T>) => {
      list.push(listener);
      return {
        dispose: () => {
          list = list.filter((l) => l !== listener);
        },
      };
    },
    fire: (event: T) => [...list].forEach((l) => l(event)),
    count: () => list.length,
  };
};

const fakeModel = (filePath: string, initialText: string) => {
  let text = initialText;
  const contentChanged = listeners<void>();
  return {
    uri: buildModelUri('p1', filePath),
    getValue: () => text,
    getPositionAt: (offset: number) => {
      const before = text.slice(0, offset).split('\n');
      return {
        lineNumber: before.length,
        column: before[before.length - 1].length + 1,
      };
    },
    onDidChangeContent: contentChanged.add,
    type: (next: string) => {
      text = next;
      contentChanged.fire();
    },
  };
};
type FakeModel = ReturnType<typeof fakeModel>;

const fakeEditor = (model: FakeModel | null) => {
  let current = model;
  let glyphMargin = false;
  let arrows: any[] = [];
  const mouseDown = listeners<any>();
  const modelChanged = listeners<void>();
  const disposed = listeners<void>();
  return {
    getModel: () => current,
    getOption: () => glyphMargin,
    updateOptions: jest.fn((options: { glyphMargin?: boolean }) => {
      if (options.glyphMargin !== undefined) glyphMargin = options.glyphMargin;
    }),
    createDecorationsCollection: () => ({
      set: (decorations: any[]) => {
        arrows = decorations;
      },
      clear: () => {
        arrows = [];
      },
    }),
    onMouseDown: mouseDown.add,
    onDidChangeModel: modelChanged.add,
    onDidDispose: disposed.add,
    // What the test looks at and does
    arrowLines: () => arrows.map((a) => a.range.startLineNumber),
    arrows: () => arrows,
    hasGlyphMargin: () => glyphMargin,
    clickGutter: (lineNumber: number, lane = RIGHT_LANE) =>
      mouseDown.fire({
        target: {
          type: GUTTER_GLYPH_MARGIN,
          detail: { glyphMarginLane: lane },
          position: { lineNumber },
        },
      }),
    clickText: (lineNumber: number) =>
      mouseDown.fire({
        target: { type: CONTENT_TEXT, detail: {}, position: { lineNumber } },
      }),
    setModel: (next: FakeModel | null) => {
      current = next;
      // Monaco drops an editor's decorations with its model
      arrows = [];
      modelChanged.fire();
    },
    dispose: () => disposed.fire(),
  };
};

const FILE = '/shop/scratch/check.sql';
const TEXT = 'select 1;\n\nselect 2\nfrom t;\n';

const renderArrows = (
  props: Partial<Parameters<typeof useSqlRunArrows>[0]> & {
    onRun?: jest.Mock;
  } = {},
) => {
  const onRun = props.onRun ?? jest.fn();
  const hook = renderHook((hookProps) => useSqlRunArrows(hookProps), {
    initialProps: {
      projectId: 'p1',
      filePath: FILE,
      enabled: true,
      onRun,
      ...props,
    },
  });
  return { ...hook, onRun };
};

beforeEach(() => {
  mockEditors = [];
  mockCreateListeners = [];
});

describe('dbt: green run arrows in the gutter of a plain .sql file', () => {
  it('draws one arrow per statement, in their own lane, on the editor showing the file', () => {
    const editor = fakeEditor(fakeModel(FILE, TEXT));
    const elsewhere = fakeEditor(fakeModel('/shop/scratch/other.sql', TEXT));
    mockEditors = [elsewhere, editor];

    renderArrows();

    expect(editor.arrowLines()).toEqual([1, 3]);
    expect(editor.hasGlyphMargin()).toBe(true);
    expect(editor.arrows()[0].options).toEqual(
      expect.objectContaining({
        glyphMarginClassName: 'dbt-sql-run-glyph',
        glyphMargin: { position: RIGHT_LANE },
      }),
    );
    expect(elsewhere.arrowLines()).toEqual([]);
  });

  it('runs the statement whose arrow is clicked', () => {
    const editor = fakeEditor(fakeModel(FILE, TEXT));
    mockEditors = [editor];
    const { onRun } = renderArrows();

    editor.clickGutter(3);

    expect(onRun).toHaveBeenCalledWith('select 2\nfrom t');
  });

  it("splits the text the connection's own way, and redraws when it changes", () => {
    const editor = fakeEditor(fakeModel(FILE, TEXT));
    mockEditors = [editor];
    // Like Oracle's splitter: the whole text is one block
    const wholeTextAsOneBlock = () => [
      {
        text: TEXT,
        startLine: 1,
        startColumn: 1,
        endLine: 4,
        endColumn: 8,
      },
    ];
    const { onRun, rerender } = renderArrows({
      parseStatements: wholeTextAsOneBlock as any,
    });

    expect(editor.arrowLines()).toEqual([1]);
    editor.clickGutter(1);
    expect(onRun).toHaveBeenCalledWith(TEXT);

    // Back to a connection without its own splitter
    rerender({ projectId: 'p1', filePath: FILE, enabled: true, onRun });
    expect(editor.arrowLines()).toEqual([1, 3]);
  });

  it('runs nothing on a click in the text, on a git change marker, or on a line without an arrow', () => {
    const editor = fakeEditor(fakeModel(FILE, TEXT));
    mockEditors = [editor];
    const { onRun } = renderArrows();

    editor.clickText(1);
    editor.clickGutter(1, LEFT_LANE);
    editor.clickGutter(2);

    expect(onRun).not.toHaveBeenCalled();
  });

  it('moves the arrows as the text is edited', () => {
    const model = fakeModel(FILE, TEXT);
    const editor = fakeEditor(model);
    mockEditors = [editor];
    const { onRun } = renderArrows();

    model.type('select 1; select 2;\n\n\nselect 3;\n');

    expect(editor.arrowLines()).toEqual([1, 1, 4]);
    editor.clickGutter(4);
    expect(onRun).toHaveBeenCalledWith('select 3');
  });

  it('uses the newest run handler without redrawing', () => {
    const editor = fakeEditor(fakeModel(FILE, TEXT));
    mockEditors = [editor];
    const first = jest.fn();
    const second = jest.fn();
    const { rerender } = renderArrows({ onRun: first });

    rerender({ projectId: 'p1', filePath: FILE, enabled: true, onRun: second });
    editor.clickGutter(1);

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith('select 1');
  });

  it('finds the editor when it is created after the file view', () => {
    jest.useFakeTimers();
    try {
      renderArrows();
      const editor = fakeEditor(null);
      mockEditors = [editor];

      act(() => {
        mockCreateListeners.forEach((listener) => listener(editor));
        // Studio sets the file's model right after creating the editor
        editor.setModel(fakeModel(FILE, TEXT));
        jest.runAllTimers();
      });

      expect(editor.arrowLines()).toEqual([1, 3]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('takes the arrows off when the editor switches to another file, and puts them back', () => {
    const model = fakeModel(FILE, TEXT);
    const editor = fakeEditor(model);
    mockEditors = [editor];
    const { onRun } = renderArrows();

    editor.setModel(fakeModel('/shop/models/orders.sql', TEXT));
    editor.clickGutter(1);
    expect(onRun).not.toHaveBeenCalled();
    expect(editor.hasGlyphMargin()).toBe(false);

    editor.setModel(model);
    expect(editor.arrowLines()).toEqual([1, 3]);
  });

  it('draws nothing when switched off, e.g. for a model', () => {
    const editor = fakeEditor(fakeModel(FILE, TEXT));
    mockEditors = [editor];

    renderArrows({ enabled: false });

    expect(editor.arrowLines()).toEqual([]);
    expect(editor.updateOptions).not.toHaveBeenCalled();
  });

  it('cleans up on unmount: no arrows, the gutter as it was, no listeners left', () => {
    const editor = fakeEditor(fakeModel(FILE, TEXT));
    mockEditors = [editor];
    const { unmount, onRun } = renderArrows();

    unmount();

    expect(editor.arrowLines()).toEqual([]);
    expect(editor.hasGlyphMargin()).toBe(false);
    expect(mockCreateListeners).toHaveLength(0);
    editor.clickGutter(1);
    expect(onRun).not.toHaveBeenCalled();
  });

  it('leaves a closed editor alone on cleanup', () => {
    const editor = fakeEditor(fakeModel(FILE, TEXT));
    mockEditors = [editor];
    const { unmount } = renderArrows();
    editor.updateOptions.mockClear();

    editor.dispose();
    unmount();

    expect(editor.updateOptions).not.toHaveBeenCalled();
  });
});

describe('dbt: what a .sql file of a project is, by its folder', () => {
  it.each([
    ['/shop/models/orders.sql', 'dbt'],
    ['/shop/models/staging/stg_orders.sql', 'dbt'],
    ['/shop/analyses/orders.sql', 'dbt'],
    ['/shop/macros/cents.sql', 'definition'],
    ['/shop/tests/positive.sql', 'definition'],
    ['/shop/snapshots/orders.sql', 'definition'],
    ['/shop/scratch/check.sql', 'plain'],
    ['/shop/check.sql', 'plain'],
    // Only the project's own folders count, not a folder of that name deeper
    ['/shop/scratch/models/orders.sql', 'plain'],
    // A folder that only starts with the name
    ['/shop/models_backup/orders.sql', 'plain'],
  ])('%s is %s', (filePath, kind) => {
    expect(sqlFileKindOf('/shop', filePath)).toBe(kind);
  });
});
