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

/**
 * The format of an Analytics page, for the Studio agent's guide. (The
 * Analytics screen agent has the same rules in its own prompt; it can move
 * to this constant in a change of its own.)
 */
export const analyticsPageFormat = `## Analytics Page Format
- Pages are Evidence-style Markdown files combining SQL blocks (\`\`\`sql query_name\`) and JSX component tags.
- Each \`\`\`sql query_name\` block defines a named dataset accessible to components via \`data={query_name}\`.
- Write complete, correct SQL — the query runs against the active database connection.
- Never write a SQL block without immediately following it with a component that renders it (e.g. DataTable, a chart, Value). Raw SQL alone is not a valid page.
- There are no other block types: \`\`\`kpi, \`\`\`chart, \`\`\`table and the like do not exist. A KPI is a \`<BigValue>\` (or \`<Value>\`), a chart one of the chart components, a table a \`<DataTable>\`.`;

/**
 * What the Studio agent (the full-window AI workspace) reads when it
 * switches on the Analytics toolset: how to make and check a page with
 * these tools, the page format and the component reference.
 */
export const studioAnalyticsGuide = `## Making an Analytics page
1. **Find the connection**: \`studio_connections_list\`. Analytics pages belong to a connection; use its id as \`connectionId\`.
2. **New page**: \`analytics_page_create\` with the connection and a title, and a \`folder\` (section) such as "sales-reports" when the user names one or the page belongs with others there. It returns the \`pageId\`. An existing page: \`analytics_pages_list\`, then \`analytics_active_page_read\`.
3. **Inspect the schema and test the SQL** with the SQL tools before writing (switch them on if needed).
4. **Write** the whole page with \`analytics_active_page_write\` (pass \`connectionId\` and \`pageId\`).
5. **Run** it with \`analytics_active_page_run\`, then **check** \`analytics_active_page_get_results\`. If a block has status \`error\`, fix the Markdown, write, run and check again.
6. Do not report success before the run has no errors. Never write a page as a file in the project: pages are stored by Analytics, not in the project folder.

### Layout for the Canvas
Pages open in a Canvas where each top-level block is a card the user can drag, edit and reorder. Lay a dashboard out with top-level blocks: \`<Row>\` with \`<Col span={N}>\` children (12 columns) for side-by-side items of different widths, \`<Grid cols={N}>\` for equal widths, \`<Header>\` for section titles and \`<Divider />\` between sections. Put each SQL block before the component that uses it.

${analyticsPageFormat}

${evidenceComponentRef}`;
