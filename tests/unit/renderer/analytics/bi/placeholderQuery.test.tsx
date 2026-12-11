import { dropUnusedPlaceholderQuery } from '../../../../../src/extensions/analytics/renderer/bi/canvas/Canvas';

const PLACEHOLDER = '```sql data\nSELECT 1 AS value\n```';

describe('dropUnusedPlaceholderQuery', () => {
  it('removes the placeholder once nothing uses it', () => {
    const md = `<BarChart data={sales} />\n${PLACEHOLDER}\n\`\`\`sql sales\nselect 1\n\`\`\`\n`;
    const out = dropUnusedPlaceholderQuery(md);
    expect(out).not.toContain('SELECT 1 AS value');
    expect(out).toContain('sql sales');
  });

  it('keeps it while a component still reads it', () => {
    const md = `<BarChart data={data} />\n${PLACEHOLDER}\n`;
    expect(dropUnusedPlaceholderQuery(md)).toBe(md);
  });

  it('keeps a data query the user changed', () => {
    const md = `<BarChart data={sales} />\n\`\`\`sql data\nselect * from t\n\`\`\`\n`;
    expect(dropUnusedPlaceholderQuery(md)).toBe(md);
  });
});

describe('block text helpers', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires, global-require
  const blocks = require('../../../../../src/extensions/analytics/shared/analyticsBi/canvas/blocks');

  it('reads and replaces the text inside a Markdown block', () => {
    const md = 'Intro\n\n<Markdown>Old note</Markdown>\n\n<Divider />\n';
    expect(blocks.getBlockText(md, 3)).toBe('Old note');
    const next = blocks.setBlockText(md, 3, 'New\nnote');
    expect(next).toContain('<Markdown>\nNew\nnote\n</Markdown>');
    expect(blocks.getBlockText(next, 3)).toBe('New\nnote');
    expect(next).toContain('<Divider />');
  });

  it('returns null for a self-closing tag', () => {
    expect(blocks.getBlockText('<Divider />\n', 1)).toBeNull();
  });
});
