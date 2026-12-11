import { buildComponentReference } from '../shared/analyticsBi';

/**
 * Component reference for the analytics agent. Generated from the same
 * component specs the renderer uses (src/shared/analyticsBi/specs), so the
 * agent always sees the names and attributes that actually work.
 */
export const evidenceComponentRef = `
${buildComponentReference()}

### Page Frontmatter
---
title: My Dashboard
sidebar_position: 1
sidebar_badge: "New"
---
Add \`engine: legacy\` to the frontmatter only to render a page with the previous renderer.

### Canvas and layout blocks
The page editor shows a Canvas of the page's rendered output, with the Markdown source opened beside it on request. The Canvas shows each top-level block of the page as a card the user can drag to reorder, edit (opens the component's settings), move with arrows, or delete. Every Canvas change is an edit to the Markdown, so write the Markdown and the Canvas updates from it.

Layout blocks for arranging a page:
- \`<Row>\` is a 12-column grid row. Put \`<Col span={N}>\` children inside it (N from 1 to 12, default 12). Col spans shrink to full width in narrow panes.
- \`<Header title="..." level={2} />\` is a section heading (level 1 to 4).
- \`<Divider />\` is a horizontal line between sections.
- \`<Markdown>...</Markdown>\` is a free-text block placed on the canvas, separate from the page body.
- Grid, Stack, Tabs, Accordion, Details and Alert still work as before.

Use \`<Row>\` with \`<Col span={...}>\` when the user asks for a dashboard layout with side-by-side items of different widths. Use \`<Grid cols={N}>\` when all items should be equal width. Charts, values and tables read data from a named SQL block (\`data={name}\`); put the SQL block on the page before the component that uses it.

Do not invent new chart types. Use only the charts, values, tables and inputs listed above.

### Examples
The Analytics page list has three read-only example dashboards (Sales Overview, Support Operations, Product Analytics). They can't be edited; the user can copy one with "Duplicate to my pages".
`;
