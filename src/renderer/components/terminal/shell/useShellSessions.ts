import React from 'react';
import { toast } from 'react-toastify';
import type { Project, ProjectRunCommand } from '../../../../types/backend';
import type { PtySessionInfo } from '../../../../types/pty';
import { path } from '../../../lib/path';
import { shellSessions } from './shellSessions';
import type { ShellSessionsState } from './shellSessions';

const DEFAULT_PROFILE_KEY = 'shellTerminal.defaultProfileId';

/** Shell the user picked as their default in the "+" menu (per machine). */
export const getPreferredProfileId = (): string | null => {
  try {
    return window.localStorage.getItem(DEFAULT_PROFILE_KEY);
  } catch {
    return null;
  }
};

export const setPreferredProfileId = (profileId: string): void => {
  try {
    window.localStorage.setItem(DEFAULT_PROFILE_KEY, profileId);
  } catch {
    // Storage unavailable: the choice simply does not persist.
  }
};

export const useShellSessionsState = (): ShellSessionsState =>
  React.useSyncExternalStore(shellSessions.subscribe, shellSessions.getState);

const errorMessage = (error: unknown): string =>
  error instanceof Error && error.message
    ? error.message
    : 'The terminal could not be started.';

/**
 * Opens a shell in the project folder. Without an explicit profile the
 * user's preferred shell is used when it still exists on this machine,
 * otherwise the system default.
 */
const resolveProfileId = async (
  profileId?: string,
): Promise<string | undefined> => {
  if (profileId) return profileId;
  const preferred = getPreferredProfileId();
  if (!preferred) return undefined;
  const { profiles } = await shellSessions.getProfiles();
  return profiles.some((profile) => profile.id === preferred)
    ? preferred
    : undefined;
};

export const openShellSession = async (
  project: Project,
  profileId?: string,
): Promise<PtySessionInfo | null> => {
  try {
    return await shellSessions.create(
      project.id,
      project.path,
      await resolveProfileId(profileId),
    );
  } catch (error) {
    toast.error(errorMessage(error));
    return null;
  }
};

/** The terminal sessions of a project that ran, or run, this command. */
const sessionsOfCommand = (
  project: Project,
  commandId: string,
): PtySessionInfo[] =>
  shellSessions
    .sessionsFor(project.id)
    .filter((session) => session.runId === commandId);

/**
 * Runs one of the project's own commands in a terminal session of its own,
 * in the user's shell. The session of an earlier run of the same command is
 * closed first, so a command has one session.
 */
export const runProjectCommand = async (
  project: Project,
  command: ProjectRunCommand,
): Promise<PtySessionInfo | null> => {
  try {
    await shellSessions.init();
    await Promise.all(
      sessionsOfCommand(project, command.id).map((session) =>
        shellSessions.kill(session.id),
      ),
    );
    const folder = command.cwd?.trim();
    let cwd = project.path;
    if (folder) {
      cwd = path.isAbsolute(folder) ? folder : path.join(project.path, folder);
    }
    return await shellSessions.create(
      project.id,
      cwd,
      await resolveProfileId(),
      {
        runId: command.id,
        command: command.command,
        title: command.name,
        env: command.env,
      },
    );
  } catch (error) {
    toast.error(
      error instanceof Error && error.message
        ? error.message
        : 'The command could not be started.',
    );
    return null;
  }
};

/** Ends a running project command. Its terminal session closes with it. */
export const stopProjectCommand = async (
  project: Project,
  commandId: string,
): Promise<void> => {
  try {
    await Promise.all(
      sessionsOfCommand(project, commandId)
        .filter((session) => !session.exited)
        .map((session) => shellSessions.kill(session.id)),
    );
  } catch (error) {
    toast.error('The command could not be stopped.');
  }
};

/** Sessions of one project plus the selected one. */
export const useProjectShellSessions = (project: Project) => {
  const state = useShellSessionsState();
  return React.useMemo(() => {
    const sessions = state.sessions.filter(
      (session) => session.projectId === project.id,
    );
    const activeId = state.activeByProject[project.id];
    const active =
      sessions.find((session) => session.id === activeId) ??
      sessions[sessions.length - 1];
    return {
      sessions,
      active,
      ready: state.ready,
      restoreError: state.restoreError,
    };
  }, [state, project.id]);
};
