/**
 * Analytics Tests
 *
 * The Analytics screen's side panel: the Analytics tab with the pages, and
 * the Data tab with the connection's tables.
 */

import { Page } from '@playwright/test';
import { test, expect } from '../../fixtures/electron-seeded.fixture';
import { openProject } from '../../helpers/window.helper';
import { NavigationSidebarComponent } from '../../page-objects/components/NavigationSidebar';
import { SchemaTreeComponent } from '../../page-objects/components/SchemaTree';
import { SqlEditorPage } from '../../page-objects/screens/SqlEditor';

const PROJECT = 'test_project';
// The seeded DuckDB connection starts empty, so the Data test makes a table
// in the SQL editor first.
const TABLE = 'e2e_analytics_orders';

// runQuery() only clicks Run, so wait for the result before the schema is
// read; otherwise the Data tab can cache a table list without the table.
const createTable = async (window: Page, sql: string): Promise<void> => {
  const sqlEditor = new SqlEditorPage(window);
  await sqlEditor.selectConnection('test_db');
  await expect(sqlEditor.monacoEditor).toBeVisible({ timeout: 10000 });
  await sqlEditor.setQuery(sql);
  await sqlEditor.runQuery();
  await expect(sqlEditor.resultsPane).toContainText(
    'Command executed successfully',
    { timeout: 30000 },
  );
};

const pickAnalyticsConnection = async (window: Page): Promise<void> => {
  await window.locator('[data-testid="analytics-connection-select"]').click();
  await window
    .locator('.MuiMenuItem-root')
    .filter({ hasText: 'test_db' })
    .first()
    .click();
};

// The project's Data section loads the schema when the project opens, before
// createTable(), and the Data tab shares that cached list; Refresh reads it
// again with the new table.
const openDataTabWithFreshSchema = async (window: Page): Promise<void> => {
  await window.getByRole('tab', { name: 'Data' }).click();
  await window.getByRole('button', { name: 'Refresh schema' }).click();
};

test.describe('Analytics', () => {
  test('should show the Analytics and Data tabs after picking a connection', async ({
    electronApp,
  }) => {
    const window = await openProject(electronApp, PROJECT);
    const nav = new NavigationSidebarComponent(window);
    await nav.goToAnalytics();

    // No tabs until a connection is picked
    await expect(
      window.getByText('Select a connection to view its Analytics pages'),
    ).toBeVisible();
    await expect(window.getByRole('tab', { name: 'Data' })).toBeHidden();

    await pickAnalyticsConnection(window);

    await expect(
      window.getByRole('tab', { name: 'Analytics', selected: true }),
    ).toBeVisible();
    await expect(
      window.getByRole('button', { name: 'Create Page' }),
    ).toBeVisible();

    await window.getByRole('tab', { name: 'Data' }).click();
    await expect(
      window.getByRole('tab', { name: 'Data', selected: true }),
    ).toBeVisible();
    await expect(
      window.getByPlaceholder('Search tables, columns...'),
    ).toBeVisible();
    await expect(
      window.getByRole('button', { name: 'Create Page' }),
    ).toBeHidden();
  });

  test('should list the connection tables in the Data tab', async ({
    electronApp,
  }) => {
    const window = await openProject(electronApp, PROJECT);
    const nav = new NavigationSidebarComponent(window);

    await nav.goToSqlEditor();
    await createTable(
      window,
      `CREATE TABLE ${TABLE} AS SELECT 1 AS id, 10 AS total`,
    );

    await nav.goToAnalytics();
    await pickAnalyticsConnection(window);
    await openDataTabWithFreshSchema(window);

    const tree = new SchemaTreeComponent(window);
    await tree.expandSchema('main');
    await tree.expectTableVisible(TABLE);

    // The menu copies names; there is no editor here to insert into
    await tree.tableRow(TABLE).click({ button: 'right' });
    await expect(tree.menuItem('copy-name')).toBeVisible();
    await expect(tree.menuItem('generate-select')).toBeHidden();
    await window.keyboard.press('Escape');

    // The search narrows the tree
    await window.getByPlaceholder('Search tables, columns...').fill('nomatch');
    await expect(tree.tableRow(TABLE)).toBeHidden();
  });

  test('should drop a table from the Data tab into an open page', async ({
    electronApp,
  }) => {
    const window = await openProject(electronApp, PROJECT);
    const nav = new NavigationSidebarComponent(window);

    await nav.goToSqlEditor();
    await createTable(window, `CREATE TABLE ${TABLE} AS SELECT 1 AS id`);

    await nav.goToAnalytics();
    await pickAnalyticsConnection(window);
    await window.getByRole('button', { name: 'Create Page' }).click();
    await window.getByLabel('Title').fill('Drop Page');
    await window.getByRole('button', { name: 'Create', exact: true }).click();
    await window.getByText('Drop Page').first().click();
    // A page opens as a canvas in Preview; the Markdown source only opens
    // in Edit
    await window
      .getByRole('group', { name: 'Page mode' })
      .getByRole('button', { name: 'Edit' })
      .click();
    await window.getByRole('button', { name: 'Show Markdown source' }).click();
    const editorLines = window.locator('.monaco-editor .view-lines').first();
    await expect(editorLines).toBeVisible({ timeout: 15000 });

    await openDataTabWithFreshSchema(window);
    const tree = new SchemaTreeComponent(window);
    await tree.expandSchema('main');
    await tree.tableRow(TABLE).dragTo(editorLines);

    // The qualified name, without Monaco's own drop adding anything
    await expect(editorLines).toContainText(`main.${TABLE}`);
    await expect(editorLines).not.toContainText('$0');
  });
});
