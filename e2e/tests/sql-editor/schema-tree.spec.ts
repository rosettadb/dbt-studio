import { Page, ElectronApplication } from '@playwright/test';
import { test, expect } from '../../fixtures/electron-seeded.fixture';
import { SqlEditorPage } from '../../page-objects/screens/SqlEditor';
import { SchemaTreeComponent } from '../../page-objects/components/SchemaTree';
import { NavigationSidebarComponent } from '../../page-objects/components/NavigationSidebar';
import { ProjectSelectionPage } from '../../page-objects/screens/ProjectSelection';
import { AppHelper } from '../../helpers/app.helper';

// Helper to find a stable window (after splash screen closes)
const findStableWindow = async (
  electronApp: ElectronApplication,
): Promise<Page> => {
  const predicate = (w: Page) => {
    const url = w.url();
    return (
      url.includes('/setup') ||
      url.includes('/main') ||
      (url.startsWith('file:') && !url.includes('splash')) ||
      url.startsWith('chrome-error:')
    );
  };

  const windows = electronApp.windows();
  const existing = windows.find(predicate);
  if (existing) return existing;

  return electronApp.waitForEvent('window', { predicate, timeout: 30000 });
};

// The seeded DuckDB connection is in-memory and empty, so each test creates
// its own table first. Running DDL refreshes the schema tree automatically.
const TABLE = 'e2e_orders';

const createSampleTable = async (sqlEditor: SqlEditorPage) => {
  await sqlEditor.setQuery(
    `CREATE TABLE ${TABLE} AS SELECT 1 AS id, 10 AS total UNION ALL SELECT 2, 20`,
  );
  await sqlEditor.runQuery();
  await sqlEditor.clearQuery();
};

test.describe('SQL Editor - Data tree interactions', () => {
  test.beforeEach(async ({ electronApp }) => {
    const mainWindow = await findStableWindow(electronApp);
    await mainWindow.waitForLoadState('domcontentloaded');

    const appHelper = new AppHelper(electronApp, mainWindow);
    await appHelper.skipSetupIfPresent();

    const projectSelection = new ProjectSelectionPage(mainWindow);
    if (await projectSelection.isVisible()) {
      const projectCard = mainWindow.locator(
        '[data-testid="project-card-test_project"]',
      );
      if (await projectCard.isVisible()) {
        await projectSelection.selectProject('test_project');
      } else {
        await projectSelection.createAndSelectProject('test_project');
      }
    }

    const nav = new NavigationSidebarComponent(mainWindow);
    await expect(mainWindow.locator('[data-testid="sidebar"]')).toBeVisible({
      timeout: 30000,
    });
    await nav.navigateTo('sql');

    const sqlEditor = new SqlEditorPage(mainWindow);
    const isEditorVisible = await sqlEditor.monacoEditor
      .isVisible({ timeout: 5000 })
      .catch(() => false);
    if (!isEditorVisible) {
      await sqlEditor.selectConnection('test_db');
      await expect(sqlEditor.monacoEditor).toBeVisible({ timeout: 10000 });
    }

    await createSampleTable(sqlEditor);
  });

  test('right-click → Generate SELECT inserts a statement for the table', async ({
    electronApp,
  }) => {
    const mainWindow = await findStableWindow(electronApp);
    const sqlEditor = new SqlEditorPage(mainWindow);
    const tree = new SchemaTreeComponent(mainWindow);

    await tree.expandSchema('main');
    await tree.expectTableVisible(TABLE);

    await tree.runTableAction(TABLE, 'generate-select');

    const text = await sqlEditor.getQueryText();
    expect(text).toContain(`FROM main.${TABLE}`);
    expect(text).toContain('LIMIT 100');
  });

  test('right-click → Preview data runs a query and shows results', async ({
    electronApp,
  }) => {
    const mainWindow = await findStableWindow(electronApp);
    const sqlEditor = new SqlEditorPage(mainWindow);
    const tree = new SchemaTreeComponent(mainWindow);

    await tree.expandSchema('main');
    await tree.expectTableVisible(TABLE);

    await tree.runTableAction(TABLE, 'preview');

    await sqlEditor.expectResultsToBeVisible();
    // Preview must not touch the editor content
    expect((await sqlEditor.getQueryText()).trim()).toBe('');
  });

  test('right-click on a column → Insert name inserts the column', async ({
    electronApp,
  }) => {
    const mainWindow = await findStableWindow(electronApp);
    const sqlEditor = new SqlEditorPage(mainWindow);
    const tree = new SchemaTreeComponent(mainWindow);

    await tree.expandSchema('main');
    await tree.expandTable(TABLE);
    await tree.runColumnAction(TABLE, 'total', 'insert-name');

    expect(await sqlEditor.getQueryText()).toContain('total');
  });

  test('renaming a view from the tree works, and its columns offer no rename', async ({
    electronApp,
  }) => {
    const mainWindow = await findStableWindow(electronApp);
    const sqlEditor = new SqlEditorPage(mainWindow);
    const tree = new SchemaTreeComponent(mainWindow);

    await tree.expandSchema('main');
    await tree.expectTableVisible(TABLE);
    await sqlEditor.setQuery(
      `CREATE VIEW e2e_big_orders AS SELECT * FROM ${TABLE}`,
    );
    await sqlEditor.runQuery();
    await tree.expectTableVisible('e2e_big_orders');
    await sqlEditor.clearQuery();

    await tree.expandTable('e2e_big_orders');
    await tree.columnRow('e2e_big_orders', 'id').click({ button: 'right' });
    await expect(tree.menuItem('copy-name')).toBeVisible();
    await expect(tree.menuItem('rename')).toHaveCount(0);
    await mainWindow.keyboard.press('Escape');
    await expect(tree.contextMenu).toBeHidden();

    await tree.runTableAction('e2e_big_orders', 'rename');
    await mainWindow
      .getByTestId('schema-tree-rename-input')
      .fill('e2e_top_orders');
    await mainWindow.getByTestId('schema-tree-rename-confirm').click();
    expect(await sqlEditor.getQueryText()).toContain(
      'ALTER VIEW main.e2e_big_orders RENAME TO e2e_top_orders;',
    );

    await sqlEditor.runQuery();
    await tree.expectTableVisible('e2e_top_orders');
    await expect(tree.tableRow('e2e_big_orders')).toHaveCount(0);
  });

  test('dragging a table into the editor inserts its qualified name', async ({
    electronApp,
  }) => {
    const mainWindow = await findStableWindow(electronApp);
    const sqlEditor = new SqlEditorPage(mainWindow);
    const tree = new SchemaTreeComponent(mainWindow);

    await tree.expandSchema('main');
    await tree.expectTableVisible(TABLE);

    await tree.dragTableTo(TABLE, sqlEditor.monacoEditor);

    expect(await sqlEditor.getQueryText()).toContain(`main.${TABLE}`);
  });

  test('right-click a schema → Show ER diagram draws it in a tab of its own', async ({
    electronApp,
  }) => {
    const mainWindow = await findStableWindow(electronApp);
    const sqlEditor = new SqlEditorPage(mainWindow);
    const tree = new SchemaTreeComponent(mainWindow);

    // One real foreign key; the sample table has no link.
    // runQuery doesn't wait for the query, so each CREATE waits until its
    // table shows in the tree: the second one references the first.
    const createTable = async (table: string, statement: string) => {
      await sqlEditor.setQuery(statement);
      await sqlEditor.runQuery();
      await tree.expectTableVisible(table);
      await sqlEditor.clearQuery();
    };
    await tree.expandSchema('main');
    await tree.expectTableVisible(TABLE);
    await createTable(
      'e2e_customers',
      'CREATE TABLE e2e_customers (id INTEGER PRIMARY KEY, name VARCHAR)',
    );
    await createTable(
      'e2e_invoices',
      'CREATE TABLE e2e_invoices (id INTEGER, customer_id INTEGER REFERENCES e2e_customers(id))',
    );

    await tree.runSchemaAction('main', 'er-diagram');

    // The diagram opens in a tab named after the schema; the editor of the
    // connection is only hidden behind it.
    const diagram = mainWindow.getByTestId('sql-er-diagram');
    await expect(diagram).toBeVisible();
    await expect(sqlEditor.editorTab('main')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(sqlEditor.monacoEditor).toBeHidden();
    await Promise.all(
      [TABLE, 'e2e_customers', 'e2e_invoices'].map((table) =>
        expect(
          diagram.locator('.react-flow__node').filter({ hasText: table }),
        ).toBeVisible(),
      ),
    );
    // A real key, so nothing is matched by name.
    await expect(diagram).toContainText('3 tables · 1 relationship');
    await expect(diagram).not.toContainText('1 relationships');
    await expect(diagram).not.toContainText('matched by name');

    // Closing the tab goes back to the editor.
    await sqlEditor.closeEditorTab('main');
    await expect(diagram).toBeHidden();
    await expect(sqlEditor.editorTab('main')).toHaveCount(0);
    await expect(sqlEditor.monacoEditor).toBeVisible();
  });

  test('the ER diagram button of a schema row opens one tab, without expanding the schema', async ({
    electronApp,
  }) => {
    const mainWindow = await findStableWindow(electronApp);
    const sqlEditor = new SqlEditorPage(mainWindow);
    const tree = new SchemaTreeComponent(mainWindow);

    await tree.expandSchema('main');
    await tree.expectTableVisible(TABLE);
    // Collapse it again: the button must not expand it.
    await tree.schemaRow('main').click();
    await expect(tree.tableRow(TABLE)).toHaveCount(0);

    const button = tree.schemaRowAction('main', 'er-diagram');
    await button.click();

    const diagram = mainWindow.getByTestId('sql-er-diagram');
    await expect(diagram).toBeVisible();
    await expect(
      diagram.locator('.react-flow__node').filter({ hasText: TABLE }),
    ).toBeVisible();
    await expect(tree.tableRow(TABLE)).toHaveCount(0);

    // Clicking it again goes to the open tab instead of opening another.
    await button.click();
    await expect(sqlEditor.editorTab('main')).toHaveCount(1);

    // Writing into the editor from the tree goes back to the editor tab.
    await tree.expandSchema('main');
    await tree.runTableAction(TABLE, 'generate-select');
    await expect(diagram).toBeHidden();
    await expect(sqlEditor.monacoEditor).toBeVisible();
    expect(await sqlEditor.getQueryText()).toContain(`main.${TABLE}`);
  });
});
