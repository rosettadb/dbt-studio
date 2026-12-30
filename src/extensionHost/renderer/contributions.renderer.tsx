import React from 'react';
import type {
  AppProvider,
  ConsoleCommand,
  DashboardCard,
  EditorAction,
  FileTreeHoverPreview,
  FileTreeIcon,
  FileTreeRowAction,
  NavigationItem,
  NewProjectSource,
  ProjectMenuGroup,
  ProjectMenuItem,
  SchemaView,
  ScreenDefinition,
  SettingsPage,
  SetupItem,
  SlotContribution,
  StatusBarItem,
  WorkspaceTab,
} from '../../extensionApi/renderer';
import {
  byOrder,
  createRegistry,
  useRegistry,
  type Registry,
} from './registry.renderer';

/**
 * The registries the shell reads. Studio's own items and extension items go
 * into the same lists; the shell does not know which is which.
 */
export const navigationItems = createRegistry<NavigationItem>({
  compare: byOrder,
});
export const screens = createRegistry<ScreenDefinition>();
export const dashboardCards = createRegistry<DashboardCard>({
  compare: byOrder,
});
export const settingsPages = createRegistry<SettingsPage>({ compare: byOrder });
export const appProviders = createRegistry<AppProvider>({ compare: byOrder });
export const editorActions = createRegistry<EditorAction>({
  compare: byOrder,
});
export const fileTreeRowActions = createRegistry<FileTreeRowAction>({
  compare: byOrder,
});
export const fileTreeHoverPreviews = createRegistry<FileTreeHoverPreview>();
export const fileTreeIcons = createRegistry<FileTreeIcon>({ compare: byOrder });
export const projectMenuItems = createRegistry<ProjectMenuItem>({
  compare: byOrder,
});
export const projectMenuGroups = createRegistry<ProjectMenuGroup>({
  compare: byOrder,
});

export const newProjectSources = createRegistry<NewProjectSource>({
  compare: byOrder,
});
export const setupItems = createRegistry<SetupItem>({ compare: byOrder });
export const consoleCommands = createRegistry<ConsoleCommand>({
  compare: byOrder,
});
export const statusBarItems = createRegistry<StatusBarItem>({
  compare: byOrder,
});

/**
 * The entries extensions added to the dropdown of the project's Run
 * button, for the component that builds it (components/projectRun).
 */
export const useProjectMenuItems = (): ReadonlyArray<ProjectMenuItem> =>
  useRegistry(projectMenuItems);

/** The groups of entries extensions added to the same dropdown. */
export const useProjectMenuGroups = (): ReadonlyArray<ProjectMenuGroup> =>
  useRegistry(projectMenuGroups);

const workspaceTabRegistries = new Map<string, Registry<WorkspaceTab>>();

/** The tabs contributed to one screen, created the first time it is asked for. */
export const workspaceTabRegistry = (
  screenId: string,
): Registry<WorkspaceTab> => {
  const existing = workspaceTabRegistries.get(screenId);
  if (existing) return existing;
  const created = createRegistry<WorkspaceTab>({ compare: byOrder });
  workspaceTabRegistries.set(screenId, created);
  return created;
};

/** The tabs contributed to a screen, for the screen that hosts them. */
export const useWorkspaceTabs = (
  screenId: string,
): ReadonlyArray<WorkspaceTab> => useRegistry(workspaceTabRegistry(screenId));

const schemaViewRegistries = new Map<string, Registry<SchemaView>>();

/** The schema views contributed to one screen, created the first time it is asked for. */
export const schemaViewRegistry = (screenId: string): Registry<SchemaView> => {
  const existing = schemaViewRegistries.get(screenId);
  if (existing) return existing;
  const created = createRegistry<SchemaView>({ compare: byOrder });
  schemaViewRegistries.set(screenId, created);
  return created;
};

/** The schema views contributed to a screen, for the screen that hosts them. */
export const useSchemaViews = (screenId: string): ReadonlyArray<SchemaView> =>
  useRegistry(schemaViewRegistry(screenId));

const slotRegistries = new Map<string, Registry<SlotContribution>>();

/** The registry behind one named slot, created the first time it is asked for. */
export const slotRegistry = (slotId: string): Registry<SlotContribution> => {
  const existing = slotRegistries.get(slotId);
  if (existing) return existing;
  const created = createRegistry<SlotContribution>({ compare: byOrder });
  slotRegistries.set(slotId, created);
  return created;
};

/** The contributions of a slot, for screens that lay them out themselves. */
export const useSlot = <P,>(
  slotId: string,
): ReadonlyArray<SlotContribution<P>> => useRegistry(slotRegistry(slotId));

type SlotProps = {
  /** Slot id, published by the screen that renders it. */
  id: string;
  /** Passed to every contributed component and to its `when`. */
  props?: Record<string, unknown>;
};

const NO_PROPS = {};

/** Renders everything contributed to a slot, in order. */
export const Slot: React.FC<SlotProps> = ({ id, props = NO_PROPS }) => {
  const contributions = useSlot<Record<string, unknown>>(id);
  return (
    <>
      {contributions
        .filter(
          (contribution) => !contribution.when || contribution.when(props),
        )
        .map((contribution) => (
          // eslint-disable-next-line react/jsx-props-no-spreading
          <contribution.Component key={contribution.id} {...props} />
        ))}
    </>
  );
};

/**
 * Whether a sidebar item is the active one for a route: the item's route or
 * anything below it (only the route itself when the item is `exact`).
 */
export const isNavigationItemActive = (
  item: NavigationItem,
  pathname: string,
): boolean => {
  if (item.exact) return pathname === item.path;
  return (item.activePaths ?? [item.path]).some(
    (activePath) =>
      pathname === activePath || pathname.startsWith(`${activePath}/`),
  );
};
