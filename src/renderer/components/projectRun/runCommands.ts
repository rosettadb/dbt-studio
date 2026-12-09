import type { ProjectRunCommand } from '../../../types/backend';

/** A command while it is edited: every field is text. */
export type RunCommandDraft = {
  id: string;
  name: string;
  command: string;
  cwd: string;
  /** One `NAME=value` per line. */
  env: string;
};

export const newRunCommandId = (): string =>
  `custom.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/**
 * Reads `NAME=value` lines. Empty lines and lines starting with `#` are
 * skipped; the value is everything after the first `=`, as written.
 * `errors` lists the lines that are not a variable.
 */
export const parseEnvText = (
  text: string,
): { env: Record<string, string>; errors: string[] } => {
  const env: Record<string, string> = {};
  const errors: string[] = [];
  text.split(/\r?\n/).forEach((rawLine) => {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) return;
    const separator = line.indexOf('=');
    const name = separator > 0 ? line.slice(0, separator).trim() : '';
    if (!name || /\s/.test(name)) {
      errors.push(line);
      return;
    }
    env[name] = line.slice(separator + 1);
  });
  return { env, errors };
};

export const formatEnvText = (env?: Record<string, string>): string =>
  Object.entries(env ?? {})
    .map(([name, value]) => `${name}=${value}`)
    .join('\n');

export const toDraft = (command: ProjectRunCommand): RunCommandDraft => ({
  id: command.id,
  name: command.name,
  command: command.command,
  cwd: command.cwd ?? '',
  env: formatEnvText(command.env),
});

/** What is wrong with a draft, per field; empty when it can be saved. */
export const validateDraft = (
  draft: RunCommandDraft,
): Partial<Record<'name' | 'command' | 'env', string>> => {
  const problems: Partial<Record<'name' | 'command' | 'env', string>> = {};
  if (!draft.name.trim()) problems.name = 'A name is required';
  if (!draft.command.trim()) problems.command = 'A command is required';
  const { errors } = parseEnvText(draft.env);
  if (errors.length > 0) {
    problems.env = `Not a NAME=value line: ${errors[0]}`;
  }
  return problems;
};

export const fromDraft = (draft: RunCommandDraft): ProjectRunCommand => {
  const { env } = parseEnvText(draft.env);
  const cwd = draft.cwd.trim();
  return {
    id: draft.id,
    name: draft.name.trim(),
    command: draft.command.trim(),
    ...(cwd ? { cwd } : {}),
    ...(Object.keys(env).length > 0 ? { env } : {}),
  };
};
