/**
 * Canvas element panel (Plan 100): two tabs, Charts and Layout. An element can
 * be clicked to add it at the end, or dragged onto a block to place it there.
 */
import React from 'react';
import { fireEvent, render, screen, createEvent } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { Canvas } from '../../../../../src/extensions/analytics/renderer/bi/canvas/Canvas';
import { BiPagePreview } from '../../../../../src/extensions/analytics/renderer/bi/BiPagePreview';

jest.mock(
  '../../../../../src/extensions/analytics/renderer/bi/markdown/MarkdownText',
  () => jest.requireActual('./markdownTextMock'),
);

const PAGE = ['---', 'title: Sales', '---', '', '<Divider />'].join('\n');

function renderCanvas(
  markdown = PAGE,
  onMarkdownChange = jest.fn(),
  readOnly = false,
) {
  const utils = render(
    <ThemeProvider theme={createTheme()}>
      <Canvas
        markdown={markdown}
        onMarkdownChange={onMarkdownChange}
        renderBlock={() => null}
        readOnly={readOnly}
      />
    </ThemeProvider>,
  );
  return { ...utils, onMarkdownChange };
}

describe('canvas element panel', () => {
  it('shows Layout and Charts tabs, with Layout first and open by default', () => {
    renderCanvas();
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(tabs).toEqual(['Layout', 'Charts']);
    expect(screen.getByRole('button', { name: 'Add Row' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add Bar Chart' })).toBeNull();
  });

  it('switches to the Layout tab', () => {
    renderCanvas();
    fireEvent.click(screen.getByRole('tab', { name: 'Layout' }));
    expect(screen.getByRole('button', { name: 'Add Row' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add Header' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add Divider' })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Add Markdown block' }),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add Bar Chart' })).toBeNull();
  });

  it('adds a clicked element at the end of the page', () => {
    const { onMarkdownChange } = renderCanvas();
    fireEvent.click(screen.getByRole('tab', { name: 'Charts' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add Big value' }));
    const next = onMarkdownChange.mock.calls[0][0] as string;
    expect(next).toContain('<BigValue data={data} />');
    expect(next).toContain('```sql data');
    expect(next.indexOf('<Divider />')).toBeLessThan(next.indexOf('<BigValue'));
  });

  it('places a dragged element before the block it is dropped on', () => {
    const { onMarkdownChange } = renderCanvas();
    fireEvent.click(screen.getByRole('tab', { name: 'Layout' }));
    const item = screen.getByRole('button', { name: 'Add Header' });
    fireEvent.dragStart(item, {
      dataTransfer: { setData: jest.fn(), effectAllowed: '' },
    });
    const block = screen.getByTestId('canvas-block');
    // jsdom gives blocks no size and drops clientY, so set the pointer in the top half.
    const withY = (event: Event) => {
      Object.defineProperty(event, 'clientY', { value: -10 });
      return event;
    };
    fireEvent(
      block,
      withY(createEvent.dragOver(block, { dataTransfer: { dropEffect: '' } })),
    );
    fireEvent(
      block,
      withY(
        createEvent.drop(block, { dataTransfer: { getData: () => 'Header' } }),
      ),
    );

    const next = onMarkdownChange.mock.calls[0][0] as string;
    expect(next.indexOf('<Header')).toBeGreaterThan(-1);
    expect(next.indexOf('<Header')).toBeLessThan(next.indexOf('<Divider />'));
  });

  it('offers every layout element the page can use', () => {
    renderCanvas();
    fireEvent.click(screen.getByRole('tab', { name: 'Layout' }));
    [
      'Row',
      'Header',
      'Divider',
      'Markdown block',
      'Grid',
      'Stack',
      'Box',
      'Tabs',
      'Accordion',
      'Alert',
      'Details',
    ].forEach((label) => {
      expect(screen.getByRole('button', { name: `Add ${label}` })).toBeTruthy();
    });
  });

  it('offers every chart and value element on the Charts tab', () => {
    renderCanvas();
    fireEvent.click(screen.getByRole('tab', { name: 'Charts' }));
    [
      'Bar Chart',
      'Line Chart',
      'Area Chart',
      'Pie Chart',
      'Donut Chart',
      'Scatter Plot',
      'Value',
      'Big value',
      'Delta',
      'Data table',
    ].forEach((label) => {
      expect(screen.getByRole('button', { name: `Add ${label}` })).toBeTruthy();
    });
  });

  it('moves a block past a hidden data query to the next visible block', () => {
    const page = [
      '---',
      'title: T',
      '---',
      '',
      '<Divider />',
      '',
      '```sql data',
      'SELECT 1',
      '```',
      '',
      '<Divider />',
    ].join('\n');
    const { onMarkdownChange } = renderCanvas(page);
    const firstDown = screen.getAllByRole('button', {
      name: 'Move Divider down',
    })[0];
    expect(firstDown.hasAttribute('disabled')).toBe(false);
    fireEvent.click(firstDown);
    const next = onMarkdownChange.mock.calls[0][0] as string;
    expect(next.trimEnd().endsWith('<Divider />')).toBe(true);
    expect(next.indexOf('```sql')).toBeLessThan(next.indexOf('<Divider />'));
  });

  it('hides the panel in read-only example pages', () => {
    renderCanvas(PAGE, jest.fn(), true);
    expect(screen.queryByRole('tab', { name: 'Charts' })).toBeNull();
    expect(screen.queryByTestId('bi-element-panel')).toBeNull();
  });
});

describe('drops between blocks and the edit dialog', () => {
  const TWO = [
    '---',
    'title: Sales',
    '---',
    '',
    '<Divider />',
    '',
    '<Divider />',
  ].join('\n');

  it('places a drop in the gap between two blocks there, not at the end', () => {
    const { onMarkdownChange } = renderCanvas(TWO);
    fireEvent.click(screen.getByRole('tab', { name: 'Layout' }));
    fireEvent.dragStart(screen.getByRole('button', { name: 'Add Header' }), {
      dataTransfer: { setData: jest.fn(), effectAllowed: '' },
    });
    // jsdom has no layout: block 0 spans 0-100, block 1 spans 120-220.
    screen.getAllByTestId('canvas-block').forEach((block, i) => {
      // eslint-disable-next-line no-param-reassign
      block.getBoundingClientRect = () =>
        ({ top: i * 120, height: 100 }) as DOMRect;
    });
    const canvas = screen.getByTestId('bi-canvas');
    const withY = (event: Event) => {
      Object.defineProperty(event, 'clientY', { value: 110 });
      return event;
    };
    fireEvent(
      canvas,
      withY(createEvent.dragOver(canvas, { dataTransfer: { dropEffect: '' } })),
    );
    fireEvent(
      canvas,
      withY(
        createEvent.drop(canvas, { dataTransfer: { getData: () => 'Header' } }),
      ),
    );

    const next = onMarkdownChange.mock.calls[0][0] as string;
    expect(next.indexOf('<Header')).toBeGreaterThan(
      next.indexOf('<Divider />'),
    );
    expect(next.indexOf('<Header')).toBeLessThan(
      next.lastIndexOf('<Divider />'),
    );
  });

  it('opens the edit dialog for an element right after it is added', () => {
    renderCanvas();
    fireEvent.click(screen.getByRole('tab', { name: 'Charts' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add Bar Chart' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText('Edit BarChart')).toBeTruthy();
  });

  it('does not open the dialog for a plain container', () => {
    renderCanvas();
    fireEvent.click(screen.getByRole('tab', { name: 'Layout' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add Row' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('reverts the page when Cancel is clicked on a newly added chart', () => {
    const { onMarkdownChange } = renderCanvas();
    fireEvent.click(screen.getByRole('tab', { name: 'Charts' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add Bar Chart' }));
    expect(screen.getByRole('dialog')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    const last =
      onMarkdownChange.mock.calls[onMarkdownChange.mock.calls.length - 1][0];
    expect(last).toBe(PAGE);
  });

  it('preserves redo history when canceling a newly added Header after an undo', () => {
    const historyRef: {
      current: {
        canUndo: boolean;
        canRedo: boolean;
        undo: () => void;
        redo: () => void;
      } | null;
    } = { current: null };

    const StatefulCanvas = () => {
      const [md, setMd] = React.useState(PAGE);
      return (
        <ThemeProvider theme={createTheme()}>
          <Canvas
            markdown={md}
            onMarkdownChange={setMd}
            renderBlock={() => null}
            onHistoryChange={(h) => {
              historyRef.current = h;
            }}
          />
        </ThemeProvider>
      );
    };

    render(<StatefulCanvas />);
    // Add a Divider (no dialog), then undo it so redo stack is non-empty.
    fireEvent.click(screen.getByRole('button', { name: 'Add Divider' }));
    expect(historyRef.current?.canUndo).toBe(true);
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(historyRef.current?.canRedo).toBe(true);

    // Add a Header (opens dialog), then cancel — redo should remain available.
    fireEvent.click(screen.getByRole('button', { name: 'Add Header' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(historyRef.current?.canRedo).toBe(true);
  });

  it('accepts drops inside top-level Grid, Stack, and Box and clears placeholder text', () => {
    const containers = [
      {
        md: '<Grid cols={2}>\n  Content goes here.\n</Grid>',
        open: '<Grid cols={2}>',
      },
      {
        md: '<Stack direction="column" spacing={2}>\n  Content goes here.\n</Stack>',
        open: '<Stack direction="column" spacing={2}>',
      },
      {
        md: '<Box p={2}>\n  Content goes here.\n</Box>',
        open: '<Box p={2}>',
      },
    ];

    containers.forEach(({ md, open }) => {
      const onMarkdownChange = jest.fn();
      const { unmount } = render(
        <ThemeProvider theme={createTheme()}>
          <Canvas
            markdown={md}
            onMarkdownChange={onMarkdownChange}
            renderBlock={(blockMd) => (
              <BiPagePreview
                markdownContent={blockMd}
                queryCache={{}}
                queryStatuses={{}}
              />
            )}
          />
        </ThemeProvider>,
      );

      fireEvent.click(screen.getByRole('tab', { name: 'Layout' }));
      fireEvent.dragStart(screen.getByRole('button', { name: 'Add Divider' }), {
        dataTransfer: { setData: jest.fn(), effectAllowed: '' },
      });

      const target = screen.getByText('Content goes here.');
      fireEvent.dragOver(target, { dataTransfer: { dropEffect: '' } });
      fireEvent.drop(target, { dataTransfer: { getData: () => 'Divider' } });

      expect(onMarkdownChange).toHaveBeenCalled();
      const next = onMarkdownChange.mock.calls[0][0] as string;
      expect(next).toContain(`${open}\n  <Divider />`);
      expect(next).not.toContain('Content goes here.');
      unmount();
    });
  });

  it('moves an existing top-level block into a Tab and clears placeholder text', () => {
    const md = [
      '<Divider />',
      '',
      '<Tabs>',
      '  <Tab label="Tab 1">',
      '    Content goes here.',
      '  </Tab>',
      '</Tabs>',
    ].join('\n');
    const onMarkdownChange = jest.fn();
    render(
      <ThemeProvider theme={createTheme()}>
        <Canvas
          markdown={md}
          onMarkdownChange={onMarkdownChange}
          renderBlock={(blockMd) => (
            <BiPagePreview
              markdownContent={blockMd}
              queryCache={{}}
              queryStatuses={{}}
            />
          )}
        />
      </ThemeProvider>,
    );

    const dragHandle = screen.getByRole('button', {
      name: 'Drag Divider to reorder',
    });
    fireEvent.dragStart(dragHandle, {
      dataTransfer: { setData: jest.fn(), effectAllowed: '' },
    });

    const tabBody = screen.getByText('Content goes here.');
    fireEvent.dragOver(tabBody, { dataTransfer: { dropEffect: '' } });
    fireEvent.drop(tabBody, { dataTransfer: { getData: () => '0' } });

    expect(onMarkdownChange).toHaveBeenCalled();
    const next = onMarkdownChange.mock.calls[0][0] as string;
    expect(next).toContain('  <Tab label="Tab 1">\n    <Divider />\n  </Tab>');
    expect(next).not.toContain('Content goes here.');
  });

  it('adds, renames, and removes tabs from the Edit Tabs dialog', () => {
    const md = [
      '<Tabs>',
      '  <Tab label="Tab 1">',
      '    First content.',
      '  </Tab>',
      '</Tabs>',
    ].join('\n');
    const onMarkdownChange = jest.fn();
    render(
      <ThemeProvider theme={createTheme()}>
        <Canvas
          markdown={md}
          onMarkdownChange={onMarkdownChange}
          renderBlock={() => null}
        />
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit Tabs' }));
    expect(screen.getByText('Edit Tabs')).toBeTruthy();

    // Rename Tab 1 and add Tab 2.
    fireEvent.change(screen.getByLabelText('Tab 1 label'), {
      target: { value: 'Overview' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add tab' }));
    fireEvent.change(screen.getByLabelText('Tab 2 label'), {
      target: { value: 'Details' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onMarkdownChange).toHaveBeenCalled();
    const next = onMarkdownChange.mock.calls[0][0] as string;
    expect(next).toContain('<Tab label="Overview">');
    expect(next).toContain('<Tab label="Details">');
    expect(next).toContain('First content.');
  });
});
