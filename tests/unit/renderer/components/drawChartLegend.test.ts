import { drawChartLegend } from '../../../../src/renderer/components/queryResult/queryVisualization/drawChartLegend';

// A box on screen, as getBoundingClientRect reports it
const placeAt = (
  element: Element,
  left: number,
  top: number,
  width: number,
  height: number,
) => {
  jest
    .spyOn(element, 'getBoundingClientRect')
    .mockReturnValue({ left, top, width, height } as DOMRect);
};

/**
 * A Recharts chart: its SVG, and an HTML legend with one item per series,
 * each an icon (an SVG path) and a label.
 */
const buildChart = (
  items: { name: string; color: string; iconPath: Record<string, string> }[],
) => {
  const wrapper = document.createElement('div');
  wrapper.className = 'recharts-wrapper';
  wrapper.innerHTML = `
    <svg class="recharts-surface"></svg>
    <div class="recharts-legend-wrapper"><ul>
      ${items
        .map(
          ({ name, color, iconPath }) => `
        <li class="recharts-legend-item">
          <svg><path ${Object.entries(iconPath)
            .map(([key, value]) => `${key}="${value}"`)
            .join(' ')}></path></svg>
          <span class="recharts-legend-item-text" style="color: ${color}">${name}</span>
        </li>`,
        )
        .join('')}
    </ul></div>`;
  document.body.appendChild(wrapper);
  const chartSvg = wrapper.querySelector('svg.recharts-surface')!;
  placeAt(chartSvg, 100, 50, 400, 300);
  wrapper.querySelectorAll('.recharts-legend-item').forEach((item, index) => {
    placeAt(item.querySelector('svg')!, 200 + index * 80, 320, 14, 14);
    placeAt(
      item.querySelector('.recharts-legend-item-text')!,
      218 + index * 80,
      320,
      50,
      14,
    );
  });
  return chartSvg as SVGSVGElement;
};

const fakeCanvas = () => {
  const drawn: unknown[][] = [];
  const ctx = {
    fillRect: (...args: unknown[]) =>
      drawn.push(['rect', ctx.fillStyle, ...args]),
    fillText: (...args: unknown[]) =>
      drawn.push(['text', ctx.fillStyle, ...args]),
    beginPath: jest.fn(),
    moveTo: (...args: unknown[]) => drawn.push(['moveTo', ...args]),
    lineTo: (...args: unknown[]) => drawn.push(['lineTo', ...args]),
    stroke: () => drawn.push(['stroke', ctx.strokeStyle]),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
    font: '',
    textBaseline: '',
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, drawn };
};

describe('drawChartLegend: the legend in a PNG export', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    jest.restoreAllMocks();
  });

  it('draws each series icon and name where they sit on the chart', () => {
    const chartSvg = buildChart([
      { name: 'total', color: 'rgb(255, 0, 0)', iconPath: { fill: '#ff0000' } },
      { name: 'count', color: 'rgb(0, 0, 255)', iconPath: { fill: '#0000ff' } },
    ]);
    const { ctx, drawn } = fakeCanvas();

    drawChartLegend(ctx, chartSvg);

    // Positions are relative to the chart's SVG (100, 50)
    expect(drawn).toEqual([
      ['rect', '#ff0000', 100, 270, 14, 14],
      ['text', 'rgb(255, 0, 0)', 'total', 118, 277],
      ['rect', '#0000ff', 180, 270, 14, 14],
      ['text', 'rgb(0, 0, 255)', 'count', 198, 277],
    ]);
  });

  it("draws a line chart's icon as a line, not a filled box", () => {
    const chartSvg = buildChart([
      {
        name: 'total',
        color: 'rgb(255, 0, 0)',
        iconPath: { fill: 'none', stroke: '#ff0000' },
      },
    ]);
    const { ctx, drawn } = fakeCanvas();

    drawChartLegend(ctx, chartSvg);

    expect(drawn.slice(0, 3)).toEqual([
      ['moveTo', 100, 277],
      ['lineTo', 114, 277],
      ['stroke', '#ff0000'],
    ]);
  });

  it('draws nothing for a chart without a legend', () => {
    const chartSvg = buildChart([]);
    const { ctx, drawn } = fakeCanvas();

    drawChartLegend(ctx, chartSvg);

    expect(drawn).toEqual([]);
  });
});
