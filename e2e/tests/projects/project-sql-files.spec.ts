/**
 * Project SQL Files Tests
 *
 * The project sidebar's foldable Files and Data sections, and how a dbt
 * project's `.sql` files run:
 * - plain SQL (outside the dbt folders): ▶ button, runs as written, and the
 *   Query Results panel shows only the result, like the SQL editor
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
  'scratch/answer.sql': 'select 42 as answer;\n',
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
const executeQueryLink = (window: Page) =>
  window.locator('.monaco-editor').getByText('Execute Query');

test.describe('Project SQL Files', () => {
  test.beforeEach(async ({ userData }) => {
    writeProjectFiles(userData);
  });

  test('should fold and unfold the Files and Data sections', async ({
    electronApp,
  }) => {
    const window = await openProject(electronApp, PROJECT);
    const filesSection = window.getByTestId('project-files-section');
    const dataSection = window.getByTestId('project-data-section');
    const filesHeader = filesSection.getByRole('button', {
      name: 'Files',
      exact: true,
    });

    // Both start open; Data picks the project's own connection
    await expect(filesHeader).toHaveAttribute('aria-expanded', 'true');
    await expect(treeRow(window, PROJECT)).toBeVisible();
    await expect(
      dataSection.getByTestId('project-sql-connection-select'),
    ).toContainText('test_db');

    await filesHeader.click();
    await expect(filesHeader).toHaveAttribute('aria-expanded', 'false');
    await expect(treeRow(window, PROJECT)).toBeHidden();

    await filesHeader.click();
    await expect(filesHeader).toHaveAttribute('aria-expanded', 'true');
    await expect(treeRow(window, PROJECT)).toBeVisible();
  });

  test('should run a plain SQL file as written and show only the result', async ({
    electronApp,
  }) => {
    const window = await openProject(electronApp, PROJECT);
    await openProjectFile(window, 'scratch/answer.sql');

    await expect(runButton(window)).toBeEnabled();
    await runButton(window).click();

    const resultsTable = window.getByTestId('sql-results-table');
    await expect(resultsTable).toBeVisible({ timeout: 30000 });
    await expect(resultsTable.locator('th').first()).toContainText('answer');
    await expect(resultsTable.locator('tbody tr').first()).toContainText('42');

    // Like the SQL editor: no Preview / History / Bookmarks tabs
    await expect(
      window.getByRole('tab', { name: 'History', exact: true }),
    ).toHaveCount(0);
    await expect(
      window.getByRole('tab', { name: 'Bookmarks', exact: true }),
    ).toHaveCount(0);
    // Checked after the run, so the editor has had time to draw any links
    await expect(executeQueryLink(window)).toHaveCount(0);
  });

  ['models/stg_orders.sql', 'analyses/order_totals.sql'].forEach(
    (relativePath) => {
      test(`should offer Execute Query, not ▶, for ${relativePath}`, async ({
        electronApp,
      }) => {
        const window = await openProject(electronApp, PROJECT);
        await openProjectFile(window, relativePath);

        await expect(executeQueryLink(window).first()).toBeVisible({
          timeout: 15000,
        });
        await expect(runButton(window)).toHaveCount(0);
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
    await expect(executeQueryLink(window)).toHaveCount(0);
  });
});
