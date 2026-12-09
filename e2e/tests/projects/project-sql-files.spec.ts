/**
 * Project SQL Files Tests
 *
 * How a dbt project's `.sql` files run, all added by the dbt extension:
 * - plain SQL (outside the dbt folders): the ▶ button and green gutter
 *   arrows run it as written on the connection picked in the Data section
 *   under the file tree, and the rows show in the SQL RESULTS tab
 * - models/ and analyses/: the Execute Query link (compiled by dbt), no ▶
 * - macros/: no run controls at all
 *
 * Models are not run here: compiling needs dbt installed on the machine.
 */

import * as fs from 'fs';
import * as path from 'path';
import { Page } from '@playwright/test';
import { test, expect } from '../../fixtures/electron-seeded.fixture';
import { openProject } from '../../helpers/window.helper';

const PROJECT = 'test_project';

/** Files written into the seeded project before it opens */
const PROJECT_FILES: Record<string, string> = {
  'scratch/answer.sql': 'select 42 as answer;\n\nselect 7 as lucky;\n',
  'models/stg_orders.sql': "select 1 as id\n-- {{ ref('orders') }}\n",
  'analyses/order_totals.sql': "select count(*) from {{ ref('stg_orders') }}\n",
  'macros/cents_to_dollars.sql':
    '{% macro cents_to_dollars(column) %}{{ column }} / 100{% endmacro %}\n',
};

const writeProjectFiles = (userData: string) => {
  const projectDir = path.join(userData, 'projects', PROJECT);
  Object.entries(PROJECT_FILES).forEach(([relativePath, content]) => {
    const filePath = path.join(projectDir, relativePath);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content);
  });
};

/** A tree row by its label (react-arborist renders rows as `treeitem`) */
const treeRow = (window: Page, name: string) =>
  window
    .getByRole('treeitem')
    .filter({ has: window.getByTitle(name, { exact: true }) })
    .first();

/** Open `folder/file.sql` from the file tree (a click on a file opens it) */
const openProjectFile = async (window: Page, relativePath: string) => {
  const [folder, file] = relativePath.split('/');
  await window.getByTitle('Refresh directories', { exact: true }).click();
  const folderRow = treeRow(window, folder);
  await expect(folderRow).toBeVisible();
  if ((await folderRow.getAttribute('aria-expanded')) !== 'true') {
    await folderRow.getByTitle(folder, { exact: true }).click();
  }
  await treeRow(window, file).getByTitle(file, { exact: true }).click();
  // The editor is ready once Monaco shows the file's text
  await expect(window.locator('.monaco-editor').first()).toBeVisible({
    timeout: 15000,
  });
};

const runButton = (window: Page) => window.getByTestId('sql-file-run');
const runArrows = (window: Page) => window.locator('.dbt-sql-run-glyph');
const executeQueryLink = (window: Page) =>
  window.locator('.monaco-editor').getByText('Execute Query');
const dataToggle = (window: Page) =>
  window.getByTestId('project-data-section-toggle');
const resultsTable = (window: Page) =>
  window.getByTestId('plain-sql-results-table');

test.describe('Project SQL Files', () => {
  test.beforeEach(async ({ userData }) => {
    writeProjectFiles(userData);
  });

  test('should keep the Data section folded until a plain SQL file opens', async ({
    electronApp,
  }) => {
    const window = await openProject(electronApp, PROJECT);
    const dataSection = window.getByTestId('project-data-section');

    await expect(dataToggle(window)).toHaveAttribute('aria-expanded', 'false');

    // A model leaves it folded
    await openProjectFile(window, 'models/stg_orders.sql');
    await expect(dataToggle(window)).toHaveAttribute('aria-expanded', 'false');

    // A plain SQL file opens it, on the project's own connection
    await openProjectFile(window, 'scratch/answer.sql');
    await expect(dataToggle(window)).toHaveAttribute('aria-expanded', 'true');
    await expect(
      dataSection.getByTestId('project-sql-connection-select'),
    ).toContainText('test_db');
    await expect(dataSection.getByPlaceholder('Filter tables')).toBeVisible();

    // And it can still be folded by hand
    await dataToggle(window).click();
    await expect(dataToggle(window)).toHaveAttribute('aria-expanded', 'false');
    await expect(dataSection.getByPlaceholder('Filter tables')).toBeHidden();
  });

  test('should run a plain SQL file as written and show the result in SQL RESULTS', async ({
    electronApp,
  }) => {
    const window = await openProject(electronApp, PROJECT);
    await openProjectFile(window, 'scratch/answer.sql');

    // One green arrow per statement, and the ▶ button
    await expect(runArrows(window)).toHaveCount(2, { timeout: 15000 });
    await expect(runButton(window)).toBeEnabled();

    // ▶ with the cursor at the top runs the first statement
    await window
      .locator('.monaco-editor .view-lines')
      .first()
      .click({
        position: { x: 5, y: 5 },
      });
    await runButton(window).click();

    await expect(resultsTable(window)).toBeVisible({ timeout: 30000 });
    await expect(resultsTable(window).locator('th').first()).toContainText(
      'answer',
    );
    await expect(
      resultsTable(window).locator('tbody tr').first(),
    ).toContainText('42');

    // The second arrow runs the second statement
    await runArrows(window).nth(1).click();
    await expect(resultsTable(window).locator('th').first()).toContainText(
      'lucky',
      { timeout: 30000 },
    );

    // The result switches to a chart and back, like the SQL editor's
    await window.getByTestId('plain-sql-view-chart').click();
    await expect(
      window.getByRole('button', { name: 'Export PNG' }),
    ).toBeVisible();
    await window.getByTestId('plain-sql-view-table').click();
    await expect(resultsTable(window)).toBeVisible();

    // Plain SQL gets no dbt Execute Query links (checked after the runs,
    // so the editor has had time to draw any)
    await expect(executeQueryLink(window)).toHaveCount(0);
  });

  ['models/stg_orders.sql', 'analyses/order_totals.sql'].forEach(
    (relativePath) => {
      test(`should offer Execute Query, not ▶ or arrows, for ${relativePath}`, async ({
        electronApp,
      }) => {
        const window = await openProject(electronApp, PROJECT);
        await openProjectFile(window, relativePath);

        await expect(executeQueryLink(window).first()).toBeVisible({
          timeout: 15000,
        });
        await expect(runButton(window)).toHaveCount(0);
        await expect(runArrows(window)).toHaveCount(0);
      });
    },
  );

  test('should show no run controls for a macro', async ({ electronApp }) => {
    const window = await openProject(electronApp, PROJECT);
    await openProjectFile(window, 'macros/cents_to_dollars.sql');

    await expect(window.locator('.monaco-editor').first()).toContainText(
      'cents_to_dollars',
    );
    await expect(runButton(window)).toHaveCount(0);
    await expect(runArrows(window)).toHaveCount(0);
    await expect(executeQueryLink(window)).toHaveCount(0);
  });
});
