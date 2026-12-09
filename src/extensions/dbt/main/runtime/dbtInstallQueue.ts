import { TaskManagerService } from '../../../../extensionApi/studioMain/taskManagerService';
import {
  isDbtRuntimeChangeTask,
  isDbtV2SwitchSubject,
  isInstallTaskType,
} from '../../../../extensionApi/studioMain/installTasksShared';

// What the install queue says about dbt right now.

const activeInstallTasks = () =>
  TaskManagerService.list().filter(
    (task) =>
      isInstallTaskType(task.type) &&
      (task.status === 'running' || task.status === 'pending'),
  );

/**
 * dbt commands can't run while dbt itself, or the Python it lives in, is
 * being replaced.
 */
export const isDbtRuntimeChanging = (): boolean =>
  activeInstallTasks().some(isDbtRuntimeChangeTask);

// v1 adapters require dbt-core < 2.0: one queued behind a switch to v2 would
// bring dbt-core back next to dbt-oss, so it is refused instead.
export const isDbtV2SwitchQueued = (): boolean =>
  activeInstallTasks().some(
    (task) => task.type === 'install:dbt' && isDbtV2SwitchSubject(task.subject),
  );
