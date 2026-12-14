import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import {
  PropEditorDialog,
  clampNumber,
  queryForTable,
  rangeErrorFor,
} from '../../../../../src/extensions/analytics/renderer/bi/canvas/PropEditorDialog';
import type { RawProp } from '../../../../../src/extensions/analytics/shared/analyticsBi/types';
import { propValueFor } from '../../../../../src/extensions/analytics/shared/analyticsBi/canvas/blocks';

const tables = [
  {
    name: 'orders',
    schema: 'main',
    columns: [
      { name: 'order_date', typeName: 'DATE' },
      { name: 'total', typeName: 'DOUBLE' },
    ],
  },
];

const props: RawProp[] = [
  { name: 'data', value: { kind: 'expr', source: 'sales' } } as RawProp,
];

describe('PropEditorDialog', () => {
  it('is at most 80% wide and offers tables for the data field', () => {
    const onSave = jest.fn();
    render(
      <PropEditorDialog
        open
        tag="BarChart"
        props={props}
        queries={[{ name: 'sales', sql: 'select 1' }]}
        tables={tables}
        onClose={jest.fn()}
        onSave={onSave}
      />,
    );
    const paper = document.querySelector('.MuiDialog-paper') as HTMLElement;
    expect(paper).toHaveStyle({ width: '80%' });
    const input = screen.getAllByPlaceholderText('Choose a query or table')[0];
    fireEvent.mouseDown(input);
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    const list = screen.getByRole('listbox');
    expect(within(list).getByText('sales')).toBeTruthy();
    fireEvent.click(within(list).getByText('main.orders'));
    fireEvent.click(screen.getByText('Save'));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ data: 'orders' }),
      [{ name: 'orders', sql: 'select * from main.orders' }],
      undefined,
    );
  });

  it('offers the columns of the chosen table', () => {
    render(
      <PropEditorDialog
        open
        tag="BarChart"
        props={[]}
        queries={[]}
        tables={tables}
        onClose={jest.fn()}
        onSave={jest.fn()}
      />,
    );
    const source = screen.getAllByPlaceholderText('Choose a query or table')[0];
    fireEvent.mouseDown(source);
    fireEvent.keyDown(source, { key: 'ArrowDown' });
    fireEvent.click(
      within(screen.getByRole('listbox')).getByText('main.orders'),
    );
    const x = screen.getAllByPlaceholderText('Choose a column')[0];
    x.focus();
    fireEvent.mouseDown(x);
    fireEvent.keyDown(x, { key: 'ArrowDown' });
    expect(
      within(screen.getByRole('listbox')).getByText('order_date'),
    ).toBeTruthy();
  });
});

describe('queryForTable', () => {
  it('reuses a matching query and renames on a clash', () => {
    const t = tables[0];
    expect(queryForTable(t, []).name).toBe('orders');
    expect(
      queryForTable(t, [{ name: 'orders', sql: 'select * from main.orders' }]),
    ).toMatchObject({ name: 'orders', exists: true });
    expect(queryForTable(t, [{ name: 'orders', sql: 'select 2' }]).name).toBe(
      'orders_2',
    );
  });
});

describe('column values', () => {
  it('writes a single column as a string and a list as an expression', () => {
    expect(propValueFor('BarChart', 'x', 'order date')).toEqual({
      kind: 'string',
      value: 'order date',
    });
    expect(propValueFor('BarChart', 'y', '["a","b"]')).toEqual({
      kind: 'expr',
      source: '["a","b"]',
    });
  });
});

describe('array and object values', () => {
  it('writes lists and objects as expressions, not strings', () => {
    expect(propValueFor('BarChart', 'colorPalette', '["#111","#222"]')).toEqual(
      {
        kind: 'expr',
        source: '["#111","#222"]',
      },
    );
    expect(propValueFor('BarChart', 'colorPalette', '#111, #222')).toEqual({
      kind: 'expr',
      source: '["#111","#222"]',
    });
    expect(propValueFor('BarChart', 'xAxisOptions', '{title:"Month"}')).toEqual(
      {
        kind: 'expr',
        source: '{title:"Month"}',
      },
    );
  });

  it('accepts a data name with braces', () => {
    expect(propValueFor('BarChart', 'data', '{orders}')).toEqual({
      kind: 'expr',
      source: 'orders',
    });
  });

  it('edits the text of a Markdown block and saves it as the body', () => {
    const onSave = jest.fn();
    render(
      <PropEditorDialog
        open
        tag="Markdown"
        props={[]}
        bodyText="Old note"
        onClose={() => undefined}
        onSave={onSave}
      />,
    );
    const box = screen.getByDisplayValue('Old note');
    fireEvent.change(box, { target: { value: 'New note' } });
    fireEvent.click(screen.getByText('Save'));
    expect(onSave).toHaveBeenCalledWith({}, [], 'New note');
  });

  it('is only as wide as a small form needs', () => {
    render(
      <PropEditorDialog
        open
        tag="Header"
        props={[]}
        onClose={() => undefined}
        onSave={() => undefined}
      />,
    );
    const paper = document.querySelector('.MuiDialog-paper') as HTMLElement;
    expect(paper).toHaveStyle({ width: '560px', maxWidth: '80%' });
  });

  it('keeps number fields inside their bounds', () => {
    expect(clampNumber('-2', { min: 1, max: 4, integer: true })).toBe('1');
    expect(clampNumber('0', { min: 1, max: 12, integer: true })).toBe('1');
    expect(clampNumber('123', { min: 1, max: 12, integer: true })).toBe('12');
    expect(clampNumber('2.6', { min: 1, max: 4, integer: true })).toBe('3');
    expect(clampNumber('{n}', { min: 1, max: 4 })).toBe('{n}');
    expect(clampNumber('', { min: 1 })).toBe('');
  });

  it('clamps a Header level on save', () => {
    const onSave = jest.fn();
    render(
      <PropEditorDialog
        open
        tag="Header"
        props={[]}
        onClose={() => undefined}
        onSave={onSave}
      />,
    );
    const level = screen.getAllByRole('spinbutton')[0];
    fireEvent.change(level, { target: { value: '-2' } });
    fireEvent.click(screen.getByText('Save'));
    expect(onSave.mock.calls[0][0]).toEqual({ level: '1' });
  });

  it('blocks minus sign on non-negative number fields', () => {
    render(
      <PropEditorDialog
        open
        tag="Header"
        props={[]}
        onClose={() => undefined}
        onSave={() => undefined}
      />,
    );
    const level = screen.getAllByRole('spinbutton')[0];
    const notPrevented = fireEvent.keyDown(level, { key: '-' });
    expect(notPrevented).toBe(false);
    // Allows '-' directly after 'e' for negative exponents (e.g. 1e-3).
    fireEvent.keyDown(level, { key: 'e' });
    const exponentMinus = fireEvent.keyDown(level, { key: '-' });
    expect(exponentMinus).toBe(true);
  });

  it('validates min/max number pairs and blocks Save when inverted', () => {
    expect(rangeErrorFor('yMax', { yMin: '10', yMax: '-4' })).toBe(
      'Must be ≥ yMin',
    );
    expect(rangeErrorFor('yMin', { yMin: '10', yMax: '-4' })).toBe(
      'Must be ≤ yMax',
    );
    expect(rangeErrorFor('yMax', { yMin: '-20', yMax: '-4' })).toBeUndefined();
    expect(rangeErrorFor('max', { min: '5', max: '2' })).toBe('Must be ≥ min');

    const onSave = jest.fn();
    render(
      <PropEditorDialog
        open
        tag="LineChart"
        props={props}
        onClose={() => undefined}
        onSave={onSave}
      />,
    );
    const [yMinInput, yMaxInput] = screen.getAllByRole('spinbutton');
    fireEvent.change(yMinInput, { target: { value: '10' } });
    fireEvent.change(yMaxInput, { target: { value: '-4' } });

    expect(screen.getByText('Must be ≥ yMin')).toBeTruthy();
    const saveBtn = screen.getByRole('button', { name: 'Save' });
    expect(saveBtn).toBeDisabled();

    fireEvent.change(yMinInput, { target: { value: '-20' } });
    expect(saveBtn).not.toBeDisabled();
    fireEvent.click(saveBtn);
    expect(onSave.mock.calls[0][0]).toEqual({ yMin: '-20', yMax: '-4' });
  });
});
