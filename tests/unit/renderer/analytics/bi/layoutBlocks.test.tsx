/**
 * Canvas layout blocks (Plan 100): Row with Col spans, Header, Divider and the
 * Markdown block render on the Plan 97 engine, next to the existing components.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { BiPagePreview } from '../../../../../src/extensions/analytics/renderer/bi/BiPagePreview';

jest.mock(
  '../../../../../src/extensions/analytics/renderer/bi/markdown/MarkdownText',
  () => jest.requireActual('./markdownTextMock'),
);

const ResizeObserverStub = jest.fn(() => ({
  observe: jest.fn(),
  unobserve: jest.fn(),
  disconnect: jest.fn(),
}));
(global as any).ResizeObserver =
  (global as any).ResizeObserver ?? ResizeObserverStub;

const ROWS = [
  { month: '2026-01', revenue: 100 },
  { month: '2026-02', revenue: 140 },
];

const PAGE = `---
title: Layout
---

\`\`\`sql sales_by_month
SELECT month, revenue FROM sales
\`\`\`

<Header title="Revenue overview" level={2} />

<Row>
  <Col span={8}>
    <BarChart data={sales_by_month} x="month" y="revenue" title="Revenue by month" />
  </Col>
  <Col span={4}>
    <BigValue data={sales_by_month} value="revenue" title="Total revenue" />
  </Col>
</Row>

<Divider />

<Markdown>A note for readers.</Markdown>
`;

function renderPage(markdown: string) {
  const theme = createTheme();
  return render(
    <ThemeProvider theme={theme}>
      <BiPagePreview
        markdownContent={markdown}
        queryCache={{ sales_by_month: ROWS }}
        queryStatuses={{ sales_by_month: 'success' }}
        showWarnings={false}
      />
    </ThemeProvider>,
  );
}

describe('canvas layout blocks', () => {
  it('renders a Header with its title', () => {
    renderPage(PAGE);
    expect(screen.getByTestId('bi-header').textContent).toBe(
      'Revenue overview',
    );
  });

  it('renders a Row with one Col per span and their components', () => {
    const { container } = renderPage(PAGE);
    expect(screen.getByTestId('bi-row')).toBeTruthy();
    const cols = container.querySelectorAll('[data-testid="bi-col"]');
    expect(cols).toHaveLength(2);
    expect(screen.getByText('Total revenue')).toBeTruthy();
    expect(screen.getByText('Revenue by month')).toBeTruthy();
  });

  it('renders a Divider and the Markdown block', () => {
    renderPage(PAGE);
    expect(screen.getByTestId('bi-divider')).toBeTruthy();
    expect(screen.getByTestId('bi-markdown-block').textContent).toContain(
      'A note for readers.',
    );
  });
});
