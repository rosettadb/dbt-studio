import { Page, ElectronApplication } from '@playwright/test';
import { test, expect } from '../../fixtures/electron.fixture';
import { ProjectSelectionPage } from '../../page-objects/screens/ProjectSelection';
import { openProjectSelection } from '../../helpers/window.helper';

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

test.describe('Project Lifecycle', () => {
  test.beforeEach(async ({ electronApp }) => {
    await openProjectSelection(electronApp);
  });

  test('should create a new project', async ({ electronApp }) => {
    const stableWindow = await findStableWindow(electronApp);
    const projectSelection = new ProjectSelectionPage(stableWindow);

    // New Project wizard: Type (dbt) → Details → Include → Create
    await projectSelection.createProject('Test_Project');

    // Verify project was created and app loaded (sidebar visible)
    const sidebar = stableWindow.locator('[data-testid="sidebar"]');
    await expect(sidebar).toBeVisible();
  });

  test('should create an Analytics project without dbt commands', async ({
    electronApp,
  }) => {
    const stableWindow = await findStableWindow(electronApp);
    const projectSelection = new ProjectSelectionPage(stableWindow);

    await projectSelection.createProject('Sales_Analysis', 'analytics');

    const sidebar = stableWindow.locator('[data-testid="sidebar"]');
    await expect(sidebar).toBeVisible();
    await expect(stableWindow.getByText('Analytics Project')).toBeVisible();
    // Analytics projects have pipelines, so the top bar's Run button runs a
    // pipeline; its menu has no dbt commands, and there is no Run History
    // panel
    await expect(stableWindow.getByTestId('run-action-button')).toHaveText(
      'Run Pipeline (Local Runner)',
    );
    await stableWindow.getByTestId('run-action-menu-button').click();
    await expect(
      stableWindow.getByRole('menuitem', {
        name: 'Run Pipeline (Local Runner)',
      }),
    ).toBeVisible();
    await expect(
      stableWindow.getByRole('menuitem', { name: 'Build', exact: true }),
    ).toHaveCount(0);
    await expect(
      stableWindow.getByRole('menuitem', { name: 'Test', exact: true }),
    ).toHaveCount(0);
    await stableWindow.keyboard.press('Escape');
    await expect(stableWindow.getByText('RUN HISTORY')).toHaveCount(0);
  });

  test.describe('with an existing project seeded', () => {
    // Seeded into database.json before the app launches (see
    // electron.fixture.ts) rather than written to the file mid-test — the
    // app only re-reads database.json on its own operations, so a write
    // made to it while the app is already running has no defined way to be
    // observed short of restarting the app.
    test.use({ extraProjects: ['Test_Project'] });

    test('should open existing project', async ({ electronApp }) => {
      const stableWindow = await findStableWindow(electronApp);
      const projectSelection = new ProjectSelectionPage(stableWindow);

      await projectSelection.selectProject('Test_Project');

      // Verify project details screen is shown (or main app)
      const sidebar = stableWindow.locator('[data-testid="sidebar"]');
      await expect(sidebar).toBeVisible();
    });

    test('should delete a project', async ({ electronApp }) => {
      const stableWindow = await findStableWindow(electronApp);

      // Get project card for verification
      const projectCard = stableWindow.locator(
        '[data-testid="project-card-Test_Project"]',
      );

      // Click options button
      const optionsBtn = stableWindow.locator(
        '[data-testid="project-options-Test_Project"]',
      );
      await optionsBtn.click();

      // Click delete option
      const deleteOption = stableWindow.locator(
        '[data-testid="context-menu-delete"]',
      );
      await deleteOption.click();

      // Confirm deletion
      const confirmBtn = stableWindow.locator(
        '[data-testid="confirm-delete-btn"]',
      );
      await confirmBtn.click();

      // Verify project is removed
      await expect(projectCard).not.toBeVisible();
    });
  });
});
