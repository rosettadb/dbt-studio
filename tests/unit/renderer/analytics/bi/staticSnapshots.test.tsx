import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import {
  buildDiscreteCombinations,
  buildPageGraph,
  parsePage,
  snapshotKey,
} from '../../../../../src/extensions/analytics/shared/analyticsBi';
import {
  StaticAnalyticsPage,
  type StaticPageData,
} from '../../../../../src/extensions/analytics/renderer/staticRuntime/AnalyticsStaticRuntime';

jest.mock(
  '../../../../../src/extensions/analytics/renderer/bi/markdown/MarkdownText',
  () => jest.requireActual('./markdownTextMock'),
);

jest.mock(
  '../../../../../src/extensions/analytics/renderer/AnalyticsPreview',
  () => ({
    AnalyticsPreview: (props: any) => {
      // eslint-disable-next-line global-require
      const mod = require('../../../../../src/extensions/analytics/renderer/bi/BiPagePreview');
      return React.createElement(mod.BiPagePreview, props);
    },
  }),
);

describe('static site discrete filter snapshots', () => {
  it('builds combinations for single-select Dropdown, ButtonGroup, and Checkbox', () => {
    const md = [
      '```sql statuses',
      'select status from orders',
      '```',
      '<Dropdown name="status" data={statuses} value="status" defaultValue="All">',
      '  <DropdownOption value="All" valueLabel="All" />',
      '</Dropdown>',
      '<Checkbox name="vip" label="VIP only" />',
      '<Dropdown name="tags" data={statuses} value="status" multiple />',
      '<TextInput name="search" />',
    ].join('\n');

    const graph = buildPageGraph(parsePage(md).nodes);
    const { interactiveInputs, combinations } = buildDiscreteCombinations(
      graph.inputs,
      {
        statuses: [{ status: 'completed' }, { status: 'placed' }],
      },
    );

    expect(interactiveInputs).toEqual(['status', 'vip']);
    // 3 status options (All, completed, placed) x 2 checkbox values = 6 combos
    expect(combinations).toHaveLength(6);
    expect(combinations.map((c) => c.values.status?.value).slice(0, 4)).toEqual(
      ['All', 'All', 'completed', 'completed'],
    );
  });

  it('caps combinations so high-cardinality dropdowns are skipped', () => {
    const md = [
      '<Dropdown name="small" defaultValue="a">',
      '  <DropdownOption value="a" />',
      '  <DropdownOption value="b" />',
      '</Dropdown>',
      '<Dropdown name="huge" data={many} value="id" />',
    ].join('\n');

    const graph = buildPageGraph(parsePage(md).nodes);
    const many = Array.from({ length: 40 }, (_, i) => ({ id: `id_${i}` }));
    const { interactiveInputs, combinations } = buildDiscreteCombinations(
      graph.inputs,
      { many },
      50,
    );

    expect(interactiveInputs).toEqual(['small']);
    expect(combinations).toHaveLength(2);
  });

  it('switches query results interactively in StaticAnalyticsPage when a Dropdown changes', () => {
    const md = [
      '```sql statuses',
      'select status from orders',
      '```',
      '```sql kpis',
      // eslint-disable-next-line no-template-curly-in-string
      "select sum(amount) as revenue from orders where status = '${inputs.status.value}'",
      '```',
      '<Dropdown name="status" title="Order Status" data={statuses} value="status" defaultValue="All">',
      '  <DropdownOption value="All" valueLabel="All" />',
      '</Dropdown>',
      '<TextInput name="note" title="Note" defaultValue="fixed" />',
      '<BigValue data={kpis} value="revenue" fmt="usd0" />',
    ].join('\n');

    const interactiveInputs = ['status'];
    const data: StaticPageData = {
      pageTitle: 'Executive Report',
      markdown: md,
      queryResults: {
        statuses: [{ status: 'completed' }, { status: 'placed' }],
        kpis: [{ revenue: 262 }],
      },
      queryStatuses: { statuses: 'success', kpis: 'success' },
      queryErrors: { statuses: null, kpis: null },
      themeMode: 'light',
      builtAt: '2026-12-14T00:00:00Z',
      truncated: { statuses: false, kpis: false },
      inputs: {
        status: { value: 'All', label: 'All' },
        note: { value: 'fixed' },
      },
      interactiveInputs,
      querySnapshots: {
        [snapshotKey(interactiveInputs, {
          status: { value: 'All', label: 'All' },
        })]: {
          queryResults: { kpis: [{ revenue: 262 }] },
          queryStatuses: { kpis: 'success' },
          queryErrors: { kpis: null },
        },
        [snapshotKey(interactiveInputs, {
          status: { value: 'completed', label: 'completed' },
        })]: {
          queryResults: { kpis: [{ revenue: 180 }] },
          queryStatuses: { kpis: 'success' },
          queryErrors: { kpis: null },
        },
      },
    };

    render(
      <ThemeProvider theme={createTheme()}>
        <StaticAnalyticsPage data={data} />
      </ThemeProvider>,
    );

    expect(screen.getByText('$262')).toBeTruthy();

    // TextInput stays disabled (read-only) while Dropdown is interactive.
    const noteInput = screen.getByLabelText('Note') as HTMLInputElement;
    expect(noteInput.disabled).toBe(true);

    const dropdown = screen.getByTestId('bi-dropdown');
    const selectButton = within(dropdown).getByRole('combobox');
    fireEvent.mouseDown(selectButton);
    fireEvent.click(screen.getByRole('option', { name: 'completed' }));

    expect(screen.getByText('$180')).toBeTruthy();
  });
});
