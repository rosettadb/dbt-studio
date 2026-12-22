/**
 * Editor diagnostics of an Analytics page (Plan 101a, issue #708 item 4):
 * what is underlined, where, and with which message.
 */
import {
  countDiagnostics,
  diagnosePage,
} from '../../../src/extensions/analytics/shared/analyticsBi';

const tables = [
  { name: 'Customer', schema: 'main' },
  { name: 'orders', schema: 'main' },
  { name: 'events', schema: 'analytics' },
];

const page = (body: string) => `---\ntitle: Test\n---\n\n${body}`;

describe('diagnosePage', () => {
  it('finds nothing wrong on a good page', () => {
    const md = page(
      [
        '```sql orders_by_month',
        "select date_trunc('month', created_at) as month, count(*) as n",
        'from orders o join Customer c on c.id = o.customer_id',
        'where extract(year from created_at) = 2024',
        'group by 1',
        '```',
        '',
        '<BarChart data={orders_by_month} x="month" y="n" />',
      ].join('\n'),
    );
    expect(diagnosePage(md, { tables })).toEqual([]);
  });

  it('underlines an unknown table with the closest match', () => {
    const md = page(
      '```sql q\nselect * from Custommer\n```\n\n<DataTable data={q} />',
    );
    const [d] = diagnosePage(md, { tables });
    expect(d).toMatchObject({
      severity: 'error',
      code: 'unknown-table',
      message: 'Unknown table "Custommer". Did you mean "Customer"?',
      line: 6,
      column: 15,
      endColumn: 24,
    });
  });

  it('does not check tables while the schema is unknown, nor CTEs, functions and other schemas', () => {
    const md = page(
      [
        '```sql q',
        'with recent as (select * from orders)',
        "select * from recent, read_csv_auto('x.csv') r",
        'join other_db.thing t on true',
        'join information_schema.tables it on true',
        '```',
        '<DataTable data={q} />',
      ].join('\n'),
    );
    expect(diagnosePage(md, { tables }).map((d) => d.code)).toEqual([]);
    expect(
      diagnosePage(
        page('```sql q\nselect * from nope\n```\n<DataTable data={q} />'),
      ),
    ).toEqual([]);
  });

  it('checks a qualified table against its schema', () => {
    const md = page(
      '```sql q\nselect * from analytics.evnts\n```\n<DataTable data={q} />',
    );
    expect(diagnosePage(md, { tables })[0].message).toBe(
      'Unknown table "analytics.evnts". Did you mean "events"?',
    );
  });

  it('flags unclosed quotes, unbalanced parentheses and semicolons', () => {
    const md = page(
      "```sql q\nselect 'open from orders\n```\n\n```sql r\nselect (1 from orders;\n```\n<DataTable data={q} />\n<DataTable data={r} />",
    );
    const codes = diagnosePage(md, { tables }).map((d) => d.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'unclosed-sql',
        'unbalanced-parens',
        'semicolon',
      ]),
    );
  });

  it('flags unknown components, attributes, missing data and bad values', () => {
    const md = page(
      [
        '```sql q',
        'select 1 as n',
        '```',
        '<BarChrt data={q} />',
        '<BarChart x="n" />',
        '<BarChart data={qq} x="n" />',
        '<BarChart data={q} x="n" colr="red" />',
      ].join('\n'),
    );
    const found = diagnosePage(md, { tables });
    const byCode = (code: string) => found.filter((d) => d.code === code);
    expect(byCode('unknown-component')[0].message).toBe(
      'Unknown component <BarChrt>. Did you mean <BarChart>?',
    );
    expect(byCode('missing-prop')[0]).toMatchObject({ line: 9 });
    expect(byCode('missing-query')[0].message).toContain('Did you mean "q"?');
    expect(byCode('unknown-prop')[0]).toMatchObject({
      severity: 'warning',
      line: 11,
    });
  });

  it('reports references to missing blocks and the database error of a block', () => {
    const md = page(
      '```sql a\nselect * from {{b}}\n```\n<DataTable data={a} />',
    );
    const found = diagnosePage(md, {
      tables,
      queryErrors: { a: 'Parser Error: syntax error at or near "selec"' },
    });
    expect(found.map((d) => d.code).sort()).toEqual([
      'database-error',
      'missing-query',
    ]);
    expect(countDiagnostics(found)).toEqual({ errors: 2, warnings: 0 });
  });

  it('accepts data={name} defined by an enclosing {#each}', () => {
    const md = page(
      [
        '{#each [[{n: 1}]] as rows}',
        '<DataTable data={rows} />',
        '{/each}',
      ].join('\n'),
    );
    expect(
      diagnosePage(md, { tables }).filter((d) => d.code === 'missing-query'),
    ).toEqual([]);
    // Outside the {#each}, the name is still unknown.
    const outside = page(
      [
        '{#each [[{n: 1}]] as rows}',
        '{/each}',
        '<DataTable data={rows} />',
      ].join('\n'),
    );
    expect(diagnosePage(outside, { tables }).map((d) => d.code)).toContain(
      'missing-query',
    );
    // Quoted strings do not resolve against {#each} scope.
    const quoted = page(
      [
        '{#each [[{n: 1}]] as rows}',
        '<DataTable data="rows" />',
        '{/each}',
      ].join('\n'),
    );
    expect(diagnosePage(quoted, { tables }).map((d) => d.code)).toContain(
      'missing-query',
    );
  });

  it('ignores {{refs}} in comments and quotes, as the runtime does', () => {
    const md = page(
      [
        '```sql q',
        "select 1 as n, '{{in_string}}' as s -- {{in_comment}}",
        '/* {{in_block_comment}} */',
        '```',
        '',
        '<DataTable data={q} />',
      ].join('\n'),
    );
    expect(diagnosePage(md, { tables })).toEqual([]);
  });

  it('checks every table of a comma-separated FROM', () => {
    const md = page(
      '```sql q\nselect * from Customer c, Custommer d where c.id = d.id\n```\n\n<DataTable data={q} />',
    );
    const unknown = diagnosePage(md, { tables }).filter(
      (d) => d.code === 'unknown-table',
    );
    expect(unknown).toHaveLength(1);
    expect(unknown[0].message).toContain('Custommer');
    // Known tables with aliases and AS, then a clause, are fine.
    const ok = page(
      '```sql q\nselect * from Customer AS c, ONLY orders o where c.id = o.id\n```\n\n<DataTable data={q} />',
    );
    expect(diagnosePage(ok, { tables })).toEqual([]);
    // A typo after a modifier following a comma is still caught.
    const badAfterMod = page(
      '```sql q\nselect * from Customer c, ONLY ordrs o where c.id = o.id\n```\n\n<DataTable data={q} />',
    );
    const badUnknown = diagnosePage(badAfterMod, { tables }).filter(
      (d) => d.code === 'unknown-table',
    );
    expect(badUnknown).toHaveLength(1);
    expect(badUnknown[0].message).toContain('ordrs');
  });

  it('flags an empty and an unclosed block', () => {
    expect(diagnosePage(page('```sql a\n\n```')).map((d) => d.code)).toEqual([
      'empty-query',
    ]);
    expect(
      diagnosePage(page('```sql a\nselect 1')).map((d) => d.code),
    ).toContain('unclosed-block');
  });
});
