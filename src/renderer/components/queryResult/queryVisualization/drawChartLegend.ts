/**
 * Draws a chart's legend onto the canvas its SVG was drawn on, at the same
 * spot. Recharts renders the legend as HTML beside the SVG, so a PNG made
 * from the SVG alone loses the labels that say which color is which series.
 */
export const drawChartLegend = (
  ctx: CanvasRenderingContext2D,
  chartSvg: SVGSVGElement,
) => {
  const chartRect = chartSvg.getBoundingClientRect();
  const legendItems =
    chartSvg
      .closest('.recharts-wrapper')
      ?.querySelectorAll('.recharts-legend-item') ?? [];

  legendItems.forEach((item) => {
    const icon = item.querySelector('svg');
    const iconPath = icon?.querySelector('path');
    if (icon && iconPath) {
      const iconRect = icon.getBoundingClientRect();
      const iconLeft = iconRect.left - chartRect.left;
      const iconTop = iconRect.top - chartRect.top;
      const fill = iconPath.getAttribute('fill');
      if (fill && fill !== 'none') {
        ctx.fillStyle = fill;
        ctx.fillRect(iconLeft, iconTop, iconRect.width, iconRect.height);
      } else {
        // A line chart's icon is a stroked line, not a filled box
        ctx.strokeStyle = iconPath.getAttribute('stroke') ?? '#000000';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(iconLeft, iconTop + iconRect.height / 2);
        ctx.lineTo(iconLeft + iconRect.width, iconTop + iconRect.height / 2);
        ctx.stroke();
      }
    }

    const label = item.querySelector('.recharts-legend-item-text');
    if (label) {
      const labelRect = label.getBoundingClientRect();
      const labelStyle = window.getComputedStyle(label);
      ctx.fillStyle = labelStyle.color;
      ctx.font = `${labelStyle.fontSize} ${labelStyle.fontFamily}`;
      ctx.textBaseline = 'middle';
      ctx.fillText(
        label.textContent ?? '',
        labelRect.left - chartRect.left,
        labelRect.top - chartRect.top + labelRect.height / 2,
      );
    }
  });
};
