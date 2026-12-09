/**
 * App Shell Tests
 *
 * The chrome around every screen: the project picker in the side panel
 * header, the top menu's cloud login button, the status bar, and the AI
 * assistant panel (without a configured provider).
 */

import { test, expect } from '../../fixtures/electron-seeded.fixture';
import { openProject } from '../../helpers/window.helper';
import { NavigationSidebarComponent } from '../../page-objects/components/NavigationSidebar';

const PROJECT = 'test_project';

test.describe('App Shell', () => {
  test('should show the selected project in the side panel picker', async ({
    electronApp,
  }) => {
    const window = await openProject(electronApp, PROJECT);

    const picker = window.getByTestId('project-select');
    await expect(picker).toContainText(PROJECT);
    // On screen, not only in the page (a collapsed panel keeps it mounted)
    await expect(picker).toBeInViewport();
    // The top bar's Run button offers the dbt commands once a project is
    // selected; "Run" is what it runs until another one is picked
    await expect(window.getByTestId('run-action-button')).toHaveText('Run');
    await expect(window.getByTestId('run-action-menu-button')).toBeVisible();
    // Note: the cloud login/dashboard button is not asserted because its
    // state comes from the host keychain, which is shared across test runs.
  });

  test('should navigate to all projects from the project switcher', async ({
    electronApp,
  }) => {
    const window = await openProject(electronApp, PROJECT);

    await window.getByTestId('project-select').click();
    const rows = window
      .getByRole('menu')
      .locator('[role="menuitem"], [role="menuitemradio"]');
    await expect(rows.first()).toHaveText('All Projects');
    await expect(rows.last()).toHaveText('Add project');
    await window.getByRole('menuitem', { name: 'All Projects' }).click();

    await expect(
      window.locator('[data-testid="project-selection"]'),
    ).toBeVisible();
    await expect(
      window.locator(`[data-testid="project-card-${PROJECT}"]`),
    ).toBeVisible();
  });

  test('should show version information in the status bar', async ({
    electronApp,
  }) => {
    const window = await openProject(electronApp, PROJECT);

    // The status bar shows the package version (app.getVersion() reports
    // Electron's version in the unpackaged dev build), so match the shape
    await expect(window.getByText(/^v\d+\.\d+\.\d+/)).toBeVisible();
    await expect(window.getByText(/Rosetta:\s*0\.0\.0-test/)).toBeVisible();
    await expect(window.getByText(/dbt:/)).toBeVisible();
    await expect(window.getByText(/Python:/)).toBeVisible();
  });

  test('should open the AI assistant and point to provider settings', async ({
    electronApp,
  }) => {
    // The assistant pane is mounted by the workspace screens (SQL/Notebooks/
    // project details), so open it from the SQL editor.
    const window = await openProject(electronApp, PROJECT);
    const nav = new NavigationSidebarComponent(window);
    await nav.goToSqlEditor();

    await window.getByRole('button', { name: 'AI Assistant (beta)' }).click();

    // With no active provider the panel points to provider settings and does
    // not ask about agent memory: initializing memory needs an active model.
    await expect(window.getByText('No AI providers configured')).toBeVisible();
    await expect(window.getByText('AI Agent Memory')).toBeHidden();
    await window
      .getByRole('button', { name: 'Open AI Provider Settings' })
      .click();

    await expect
      .poll(() => window.url())
      .toContain('/app/settings/ai-providers');
    await expect(window.getByText('No AI Providers Configured')).toBeVisible();
  });
});
