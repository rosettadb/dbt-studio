/**
 * Nested elements on the canvas (Plan 100): each one gets its own hover
 * controls, and removing one takes its whole element with it.
 */
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { removeComponentAt } from '../../../../../src/extensions/analytics/shared/analyticsBi/canvas/blocks';
import { CanvasNodeFrame } from '../../../../../src/extensions/analytics/renderer/bi/canvas/CanvasNodeFrame';
import {
  CanvasEditContext,
  type CanvasEditApi,
} from '../../../../../src/extensions/analytics/renderer/bi/canvas/CanvasEditContext';
import type { ComponentNode } from '../../../../../src/extensions/analytics/renderer/bi/engine';

const PAGE = [
  '---', // 1
  'title: Sales', // 2
  '---', // 3
  '', // 4
  '<Row>', // 5
  '  <Col span={6}>', // 6
  '    <BarChart data={d} x="a" y="b" />', // 7
  '  </Col>', // 8
  '  <Col span={6}>', // 9
  '    <BigValue data={d} />', // 10
  '  </Col>', // 11
  '</Row>', // 12
].join('\n');

describe('removeComponentAt', () => {
  it('removes a container with all of its children', () => {
    const next = removeComponentAt(PAGE, 6, 'Col');
    expect(next.split('\n')).toEqual(
      PAGE.split('\n').filter((_, i) => i < 5 || i > 7),
    );
  });

  it('removes a self-closing element on its own line', () => {
    const next = removeComponentAt(PAGE, 7, 'BarChart');
    expect(next).not.toContain('BarChart');
    expect(next).toContain('<Col span={6}>');
    expect(next.split('\n')).toHaveLength(PAGE.split('\n').length - 1);
  });

  it('leaves the page alone when no opening tag starts on that line', () => {
    expect(removeComponentAt(PAGE, 1, 'Col')).toBe(PAGE);
    expect(removeComponentAt(PAGE, 8, 'Col')).toBe(PAGE);
    expect(removeComponentAt(PAGE, 6, 'Row')).toBe(PAGE);
  });
});

describe('CanvasNodeFrame', () => {
  const theme = createTheme();
  // Col sits on line 2 of its block's text; the block starts on line 5 of the page.
  const col = {
    type: 'component',
    tag: 'Col',
    props: [],
    children: [],
    selfClosing: false,
    line: 2,
  } as unknown as ComponentNode;

  const renderWith = (api: CanvasEditApi | null) =>
    render(
      <ThemeProvider theme={theme}>
        <CanvasEditContext.Provider value={api}>
          <CanvasNodeFrame node={col}>
            <span>child</span>
          </CanvasNodeFrame>
        </CanvasEditContext.Provider>
      </ThemeProvider>,
    );

  const extra = {
    dragging: false,
    movingLine: null,
    startMove: jest.fn(),
    endMove: jest.fn(),
    dropInside: jest.fn(),
    resizeColumn: jest.fn(),
  };

  it('renders only its children outside the canvas', () => {
    renderWith(null);
    expect(screen.getByText('child')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Delete Col' })).toBeNull();
  });

  it('shows controls for a nested element and reports its page line', () => {
    const onEdit = jest.fn();
    const onRemove = jest.fn();
    renderWith({ lineOffset: 4, rootLine: 5, onEdit, onRemove, ...extra });
    fireEvent.click(screen.getByRole('button', { name: 'Edit Col' }));
    expect(onEdit).toHaveBeenCalledWith(6, 'Col', []);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Col' }));
    expect(onRemove).toHaveBeenCalledWith(6, 'Col');
  });

  it('gives the top-level block no second set of controls', () => {
    renderWith({
      lineOffset: 3,
      rootLine: 5,
      onEdit: jest.fn(),
      onRemove: jest.fn(),
      ...extra,
    });
    expect(screen.queryByRole('button', { name: 'Delete Col' })).toBeNull();
    expect(screen.getByText('child')).toBeTruthy();
  });
});
