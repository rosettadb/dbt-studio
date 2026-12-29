/**
 * Sidebar Navigation Tests
 *
 * Verifies that every main navigation item is present once a project is
 * open, and that clicking through lands on the expected screen. Uses the
 * seeded fixture so a project and a DuckDB connection already exist.
 */

import { Page, ElectronApplication } from '@playwright/test';
import { test, expect } from '../../fixtures/electron-seeded.fixture';
import {
  NavigationSidebarComponent,
  NAV_ITEMS,
} from '../../page-objects/components/NavigationSidebar';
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

  // eslint-disable-next-line no-console
  console.log('Waiting for stable app window...');
  return electronApp.waitForEvent('window', {
    predicate,
    timeout: 30000,
  });
};

test.describe('Sidebar Navigation', () => {
  test.beforeEach(async ({ electronApp }) => {
    const mainWindow = await findStableWindow(electronApp);
    await mainWindow.waitForLoadState('domcontentloaded');

    const appHelper = new AppHelper(electronApp, mainWindow);
    await appHelper.skipSetupIfPresent();

    // Land in the main app with the seeded project selected
    const projectSelection = new ProjectSelectionPage(mainWindow);
    if (await projectSelection.isVisible()) {
      await projectSelection.selectProject('test_project');
    }

    await expect(mainWindow.locator('[data-testid="sidebar"]')).toBeVisible({
      timeout: 30000,
    });
  });

  test('should show every navigation item', async ({ electronApp }) => {
    const mainWindow = await findStableWindow(electronApp);
    const nav = new NavigationSidebarComponent(mainWindow);

    await nav.expectToBeVisible();
    // eslint-disable-next-line no-restricted-syntax
    for (const item of NAV_ITEMS) {
      // eslint-disable-next-line no-await-in-loop
      await nav.expectNavItemVisible(item);
    }
  });

  test('should open the SQL editor', async ({ electronApp }) => {
    const mainWindow = await findStableWindow(electronApp);
    const nav = new NavigationSidebarComponent(mainWindow);

    await nav.goToSqlEditor();

    // The screen-level testid lives on AppLayout, which does not forward it,
    // so the connection selector in the SQL side panel is the screen marker.
    await expect(
      mainWindow.locator('[data-testid="sql-connection-select"]'),
    ).toBeVisible();
    await nav.expectActiveItem('sql');
  });

  test('should open Analytics, with no Analytics tab in the SQL editor', async ({
    electronApp,
  }) => {
    const mainWindow = await findStableWindow(electronApp);
    const nav = new NavigationSidebarComponent(mainWindow);

    await nav.goToAnalytics();

    await expect(
      mainWindow.locator('[data-testid="analytics-connection-select"]'),
    ).toBeVisible();
    await expect(mainWindow.getByTestId('analytics-gallery')).toBeVisible();
    await nav.expectActiveItem('analytics');

    await nav.goToSqlEditor();
    await expect(
      mainWindow.locator('[data-testid="sql-connection-select"]'),
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('tab', { name: 'Analytics' }),
    ).toBeHidden();
  });

  test('should list connections in the SQL editor picker and open the full list', async ({
    electronApp,
  }) => {
    const mainWindow = await findStableWindow(electronApp);
    const nav = new NavigationSidebarComponent(mainWindow);

    await nav.goToSqlEditor();
    await mainWindow.getByTestId('sql-connection-select').click();

    // All Connections first, the connections, then Add connection last
    const rows = mainWindow
      .getByRole('menu')
      .locator('[role="menuitem"], [role="menuitemradio"]');
    await expect(rows).toHaveText([
      'All Connections',
      'test_db',
      'Add connection',
    ]);

    await rows.first().click();
    await expect(
      mainWindow.getByRole('heading', { name: 'Connections', exact: true }),
    ).toBeVisible();
  });

  test('should open Connections and list the seeded connection', async ({
    electronApp,
  }) => {
    const mainWindow = await findStableWindow(electronApp);
    const nav = new NavigationSidebarComponent(mainWindow);

    await nav.goToConnections();

    await expect(
      mainWindow.getByRole('heading', { name: 'Connections', exact: true }),
    ).toBeVisible();
    await expect(
      mainWindow.getByText('Database Connections (1)'),
    ).toBeVisible();
    // The name also appears in the side panel list, so scope to the card grid;
    // exact so the card's "Path: test_db.duckdb" line doesn't match as well
    await expect(
      mainWindow.getByRole('main').getByText('test_db', { exact: true }),
    ).toBeVisible();
    await nav.expectActiveItem('connections');
  });

  test('should open Notebooks with a connection selector', async ({
    electronApp,
  }) => {
    const mainWindow = await findStableWindow(electronApp);
    const nav = new NavigationSidebarComponent(mainWindow);

    await nav.goToNotebooks();

    await expect(
      mainWindow.locator('[data-testid="notebooks-connection-select"]'),
    ).toBeVisible();
    await nav.expectActiveItem('notebooks');
  });

  test('should open Settings and switch to the About section', async ({
    electronApp,
  }) => {
    const mainWindow = await findStableWindow(electronApp);
    const nav = new NavigationSidebarComponent(mainWindow);

    await nav.goToSettings();
    await nav.expectActiveItem('settings');

    // Settings categories are listed in the side panel
    await expect(mainWindow.getByText('Local Runner')).toBeVisible();
    await expect(mainWindow.getByText('About', { exact: true })).toBeVisible();

    await mainWindow.getByText('About', { exact: true }).click();

    await expect(
      mainWindow.getByText(/Version .+ \(Official Build\)/),
    ).toBeVisible();
  });

  test('should place AI Workbench right under Flows', async ({
    electronApp,
  }) => {
    const mainWindow = await findStableWindow(electronApp);
    const nav = new NavigationSidebarComponent(mainWindow);

    const [flowsBox, aiWorkspaceBox] = await Promise.all([
      nav.flowsNavItem.boundingBox(),
      nav.aiWorkspaceNavItem.boundingBox(),
    ]);
    expect(aiWorkspaceBox!.y).toBeGreaterThan(flowsBox!.y);
    // The next item down: nothing between Flows and AI Workbench.
    expect(aiWorkspaceBox!.y - flowsBox!.y).toBeLessThan(
      flowsBox!.height * 1.5,
    );
  });

  test('should open the AI workbench next to the sidebar and leave it from there', async ({
    electronApp,
  }) => {
    const mainWindow = await findStableWindow(electronApp);
    const nav = new NavigationSidebarComponent(mainWindow);
    const workspace = mainWindow.getByRole('main', { name: 'AI workbench' });
    const sqlScreenMarker = mainWindow.locator(
      '[data-testid="sql-connection-select"]',
    );
    // The screens stay mounted under the workspace, hidden with their area;
    // the picker above sits in the side panel, which is only shrunk to 0.
    const screensArea = mainWindow.locator(
      'main:not([aria-label="AI workbench"])',
    );

    await nav.goToSqlEditor();
    await expect(sqlScreenMarker).toBeVisible();

    await nav.goToAiWorkspace();
    await expect(workspace).toBeVisible();
    // The sidebar stays, with the workspace as its active item.
    await nav.expectToBeVisible();
    await nav.expectHighlightedItem('ai-workspace');
    await nav.expectNotHighlightedItem('sql');
    await expect(screensArea).toBeHidden();
    // The way back is the sidebar: no Open IDE button.
    await expect(
      mainWindow.getByRole('button', { name: 'Open IDE' }),
    ).toHaveCount(0);

    // Another item leaves the workspace for its screen.
    await nav.goToSqlEditor();
    await expect(workspace).toBeHidden();
    await expect(screensArea).toBeVisible();
    await expect(sqlScreenMarker).toBeVisible();
    await nav.expectHighlightedItem('sql');
    await nav.expectNotHighlightedItem('ai-workspace');
  });

  test('should maximize and minimize the AI workbench', async ({
    electronApp,
  }) => {
    const mainWindow = await findStableWindow(electronApp);
    const nav = new NavigationSidebarComponent(mainWindow);
    const workspace = mainWindow.getByRole('main', { name: 'AI workbench' });
    const maximize = mainWindow.getByRole('button', {
      name: 'Maximize the AI workbench',
    });
    const minimize = mainWindow.getByRole('button', {
      name: 'Minimize the AI workbench',
    });
    const workspaceSettings = mainWindow
      .getByRole('navigation', { name: 'Conversations' })
      .getByRole('button', { name: 'Settings', exact: true });

    // Minimized to start with: the sidebar has the settings.
    await nav.goToAiWorkspace();
    await expect(workspace).toBeVisible();
    await expect(maximize).toBeVisible();
    await nav.expectToBeVisible();
    await expect(workspaceSettings).toHaveCount(0);
    // The settings are the way to what the three-dots menu had.
    await expect(
      mainWindow.getByRole('button', { name: 'More options' }),
    ).toHaveCount(0);
    // The button of the side panel is the last one at the top right.
    const maximizeBox = await maximize.boundingBox();
    const sidePanelBox = await mainWindow
      .getByRole('button', { name: 'Preview', exact: true })
      .boundingBox();
    expect(maximizeBox!.x + maximizeBox!.width).toBeLessThanOrEqual(
      sidePanelBox!.x,
    );

    // Maximized: no sidebar, and a Settings button that opens the AI settings
    // inside the workspace.
    await maximize.click();
    await nav.expectToBeHidden();
    await expect(workspace).toBeVisible();
    await workspaceSettings.click();
    await expect(
      mainWindow.getByRole('tab', { name: 'Agent Memory' }),
    ).toBeVisible();
    await nav.expectToBeHidden();
    await mainWindow
      .getByRole('button', { name: 'Back to conversations' })
      .click();
    await expect(workspace).toBeVisible();

    // Minimized again: the sidebar is back and leads to the screens.
    await minimize.click();
    await nav.expectToBeVisible();
    await expect(workspaceSettings).toHaveCount(0);
    await nav.goToSqlEditor();
    await expect(workspace).toBeHidden();
  });

  test('should not offer the AI workbench in the top bar', async ({
    electronApp,
  }) => {
    const mainWindow = await findStableWindow(electronApp);
    const nav = new NavigationSidebarComponent(mainWindow);

    await nav.goToSqlEditor();
    await expect(
      mainWindow.locator('[data-testid="sql-connection-select"]'),
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('button', { name: 'Open the AI workbench' }),
    ).toHaveCount(0);
  });

  test('should keep the SQL editor state when navigating away and back', async ({
    electronApp,
  }) => {
    const mainWindow = await findStableWindow(electronApp);
    const nav = new NavigationSidebarComponent(mainWindow);

    const sqlScreenMarker = mainWindow.locator(
      '[data-testid="sql-connection-select"]',
    );

    await nav.goToSqlEditor();
    await expect(sqlScreenMarker).toBeVisible();

    await nav.goToConnections();
    await expect(
      mainWindow.getByRole('heading', { name: 'Connections', exact: true }),
    ).toBeVisible();
    await expect(sqlScreenMarker).toBeHidden();

    await nav.goToSqlEditor();
    await expect(sqlScreenMarker).toBeVisible();
    await nav.expectActiveItem('sql');
    await nav.expectNotActiveItem('connections');
  });
});
