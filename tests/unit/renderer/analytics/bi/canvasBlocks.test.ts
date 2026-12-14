import {
  appendBlock,
  getBlockText,
  insertBlock,
  insertInside,
  moveBlock,
  moveBlockInside,
  moveComponent,
  propValueFor,
  removeBlock,
  setBlockText,
  setComponentProp,
  sqlBlock,
  topLevelBlocks,
} from '../../../../../src/extensions/analytics/shared/analyticsBi/canvas/blocks';
import { parsePage } from '../../../../../src/extensions/analytics/shared/analyticsBi/parser';

const PAGE = [
  '---',
  'title: Sales',
  '---',
  '',
  '# Sales',
  '',
  '```sql sales',
  'SELECT month, revenue FROM sales',
  '```',
  '',
  '<Header title="Revenue" level={2} />',
  '',
  '<BarChart data={sales} x="month" y="revenue" />',
  '',
  '<Divider />',
].join('\n');

describe('topLevelBlocks', () => {
  it('lists each top-level block with its kind and line range', () => {
    const blocks = topLevelBlocks(PAGE);
    expect(blocks.map((b) => b.kind)).toEqual([
      'markdown',
      'sql',
      'component',
      'component',
      'component',
    ]);
    expect(blocks.map((b) => b.tag)).toEqual([
      undefined,
      undefined,
      'Header',
      'BarChart',
      'Divider',
    ]);
    expect(blocks[1].line).toBe(7);
  });
});

describe('moveBlock', () => {
  it('does nothing when the block stays where it is', () => {
    expect(moveBlock(PAGE, 2, 2)).toBe(PAGE);
  });

  it('moves a component above its neighbour and keeps every other line', () => {
    const moved = moveBlock(PAGE, 4, 2);
    const blocks = topLevelBlocks(moved);
    expect(blocks.map((b) => b.tag)).toEqual([
      undefined,
      undefined,
      'Divider',
      'Header',
      'BarChart',
    ]);
    expect(moved.split('\n').sort()).toEqual(PAGE.split('\n').sort());
  });

  it('keeps frontmatter in place when moving the first content block', () => {
    const moved = moveBlock(PAGE, 0, 2);
    expect(moved.startsWith('---\ntitle: Sales\n---\n')).toBe(true);
    expect(parsePage(moved).frontmatter.title).toBe('Sales');
  });
});

describe('setComponentProp', () => {
  it('sets a string prop on an existing component', () => {
    const next = setComponentProp(PAGE, 11, 'title', {
      kind: 'string',
      value: 'Monthly revenue',
    });
    const header = parsePage(next).nodes.find(
      (n) => n.type === 'component' && n.tag === 'Header',
    );
    expect(header).toBeDefined();
    expect(header?.type === 'component' ? header.props : []).toEqual(
      expect.arrayContaining([
        {
          name: 'title',
          value: { kind: 'string', value: 'Monthly revenue' },
        },
        { name: 'level', value: { kind: 'expr', source: '2' } },
      ]),
    );
  });

  it('removes a prop when the value is undefined', () => {
    const next = setComponentProp(PAGE, 11, 'level', undefined);
    expect(next).toContain('<Header title="Revenue" />');
  });

  it('keeps the self-closing form of the tag', () => {
    const next = setComponentProp(PAGE, 15, 'x', undefined);
    expect(next).toBe(PAGE);
  });

  it('writes a numeric span as an expression', () => {
    const value = propValueFor('Col', 'span', 6);
    expect(value).toEqual({ kind: 'expr', source: '6' });
    const text = propValueFor('Col', 'span', '4');
    expect(text).toEqual({ kind: 'expr', source: '4' });
  });
});

describe('insertBlock', () => {
  it('places a block before the block at the given index', () => {
    const next = insertBlock(PAGE, 4, '<Markdown>Note.</Markdown>');
    expect(topLevelBlocks(next).map((b) => b.tag)).toEqual([
      undefined,
      undefined,
      'Header',
      'BarChart',
      'Markdown',
      'Divider',
    ]);
  });

  it('appends when the index is past the last block', () => {
    const next = insertBlock(PAGE, 99, '<Divider />');
    expect(topLevelBlocks(next).at(-1)?.tag).toBe('Divider');
    expect(topLevelBlocks(next)).toHaveLength(6);
  });

  it('inserts at the top of the content, below the frontmatter', () => {
    const next = insertBlock(PAGE, 0, '<Divider />');
    expect(next.startsWith('---\ntitle: Sales\n---\n')).toBe(true);
    expect(parsePage(next).frontmatter.title).toBe('Sales');
    expect(topLevelBlocks(next)[0].tag).toBe('Divider');
  });
});

describe('appendBlock, removeBlock and sqlBlock', () => {
  it('appends a block after a blank line', () => {
    const next = appendBlock('# Title', '<Divider />');
    expect(next).toBe('# Title\n\n<Divider />\n');
  });

  it('removes one top-level block', () => {
    const next = removeBlock(PAGE, 4);
    expect(topLevelBlocks(next).map((b) => b.tag)).toEqual([
      undefined,
      undefined,
      'Header',
      'BarChart',
    ]);
  });

  it('builds a named SQL block', () => {
    expect(sqlBlock('sales', 'SELECT 1')).toBe('```sql sales\nSELECT 1\n```');
  });
});

describe('insertInside', () => {
  const ROW = [
    '<Row>',
    '  <Col span={12}>',
    '    Text',
    '  </Col>',
    '</Row>',
  ].join('\n');

  it('adds the element at the end of a section', () => {
    const next = insertInside(ROW, 2, 'Col', null, '<Divider />');
    expect(next).toBe(
      [
        '<Row>',
        '  <Col span={12}>',
        '    Text',
        '    <Divider />',
        '  </Col>',
        '</Row>',
      ].join('\n'),
    );
  });

  it('adds the element before a given child', () => {
    const md = [
      '<Stack>',
      '  <Divider />',
      '  <Header title="A" />',
      '</Stack>',
    ].join('\n');
    const next = insertInside(
      md,
      1,
      'Stack',
      3,
      '<Alert status="info">Note</Alert>',
    );
    expect(next.split('\n')).toEqual([
      '<Stack>',
      '  <Divider />',
      '  <Alert status="info">Note</Alert>',
      '  <Header title="A" />',
      '</Stack>',
    ]);
  });

  it('leaves the page unchanged for a self-closing container or a wrong line', () => {
    const md = '<Col span={12} />';
    expect(insertInside(md, 1, 'Col', null, '<Divider />')).toBe(md);
    expect(insertInside(ROW, 1, 'Stack', null, '<Divider />')).toBe(ROW);
  });

  it('removes starter placeholder text when inserting into a section', () => {
    const tab = [
      '<Tabs>',
      '  <Tab label="Tab 1">',
      '    Content goes here.',
      '  </Tab>',
      '</Tabs>',
    ].join('\n');
    const next = insertInside(tab, 2, 'Tab', null, '<Divider />');
    expect(next.split('\n')).toEqual([
      '<Tabs>',
      '  <Tab label="Tab 1">',
      '    <Divider />',
      '  </Tab>',
      '</Tabs>',
    ]);

    const col = [
      '<Row>',
      '  <Col span={12}>',
      '    Text or a component goes here.',
      '  </Col>',
      '</Row>',
    ].join('\n');
    expect(insertInside(col, 2, 'Col', null, '<Divider />')).not.toContain(
      'Text or a component goes here.',
    );
  });
});

describe('moveComponent', () => {
  const PAGE_TWO_COLS = [
    '<Row>',
    '  <Col span={6}>',
    '    <Divider />',
    '    Text',
    '  </Col>',
    '  <Col span={6}>',
    '    Other',
    '  </Col>',
    '</Row>',
  ].join('\n');

  it('moves an element into another section, keeping its indent', () => {
    const next = moveComponent(PAGE_TWO_COLS, 3, 'Divider', 6, 'Col', null);
    expect(next.split('\n')).toEqual([
      '<Row>',
      '  <Col span={6}>',
      '    Text',
      '  </Col>',
      '  <Col span={6}>',
      '    Other',
      '    <Divider />',
      '  </Col>',
      '</Row>',
    ]);
  });

  it('refuses to move an element into itself', () => {
    const md = '<Stack>\n  <Stack>\n    <Divider />\n  </Stack>\n</Stack>';
    expect(moveComponent(md, 2, 'Stack', 2, 'Stack', null)).toBe(md);
  });

  it('strips placeholder text when moving an existing component into a Tab', () => {
    const md = [
      '<Divider />',
      '',
      '<Tabs>',
      '  <Tab label="Tab 1">',
      '    Content goes here.',
      '  </Tab>',
      '</Tabs>',
    ].join('\n');
    const next = moveComponent(md, 1, 'Divider', 4, 'Tab', null);
    expect(next).not.toContain('Content goes here.');
    expect(next).toContain('  <Tab label="Tab 1">\n    <Divider />\n  </Tab>');
  });

  it('moves a plain markdown block into a section and strips placeholder text', () => {
    const md = [
      'Hello world.',
      '',
      '<Box p={2}>',
      '  Content goes here.',
      '</Box>',
    ].join('\n');
    const next = moveBlockInside(md, 0, 3, 'Box', null);
    expect(next).not.toContain('Content goes here.');
    expect(next).toContain('<Box p={2}>\n  Hello world.\n</Box>');
  });

  it('preserves relative indentation and separates adjacent paragraphs in moveBlockInside', () => {
    const md = [
      '- parent',
      '  - child',
      '',
      '<Box p={2}>',
      '  Existing paragraph.',
      '</Box>',
    ].join('\n');
    const next = moveBlockInside(md, 0, 4, 'Box', null);
    expect(next).toContain(
      '<Box p={2}>\n  Existing paragraph.\n\n  - parent\n    - child\n</Box>',
    );
  });

  it('escapes backslashes and removes aliases in setComponentProp', () => {
    const md = '<BarChart data={d} height={200} title="ok" />';
    const withHeight = setComponentProp(md, 1, 'chartAreaHeight', {
      kind: 'expr',
      source: '300',
    });
    expect(withHeight).not.toContain('height={200}');
    expect(withHeight).toContain('chartAreaHeight={300}');

    const withSlash = setComponentProp(md, 1, 'title', {
      kind: 'string',
      value: 'C:\\path\\',
    });
    expect(withSlash).toContain('title={"C:\\\\path\\\\"}');
  });

  it('matches nested same-name tags in getBlockText and setBlockText', () => {
    const md = '<Markdown>Outer <Markdown>inner</Markdown> tail</Markdown>';
    expect(getBlockText(md, 1)).toBe('Outer <Markdown>inner</Markdown> tail');
    expect(setBlockText(md, 1, 'Replaced')).toBe(
      '<Markdown>Replaced</Markdown>',
    );
  });
});

describe('removeBlock on a single-line tag followed by markdown', () => {
  it('removes a self-closing unknown tag that shares its line with the next block', () => {
    const md = [
      '```sql orders',
      'select 1 as x',
      '```',
      '',
      '<LastRefreshed />',
      '',
      '# Revenue Trend',
      '',
      '<LineChart data={orders} x="x" y="x" />',
    ].join('\n');
    const blocks = topLevelBlocks(md);
    const tagged = blocks.find((b) => b.tag === 'LastRefreshed');
    expect(tagged && tagged.endLine > tagged.startLine).toBe(true);
    const after = removeBlock(md, tagged!.index);
    expect(after).not.toContain('<LastRefreshed />');
    expect(after).toContain('# Revenue Trend');
    expect(after).toContain('<LineChart');
  });
});
