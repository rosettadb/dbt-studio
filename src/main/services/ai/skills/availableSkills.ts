import * as fs from 'fs/promises';
import * as path from 'path';
import { discoverSkills } from './skillsDiscovery';
import {
  listRegisteredSkills,
  type AiSkill,
  type AiSkillText,
} from './skillsRegistry';

/**
 * A skill the assistant can load in a chat, wherever it comes from: the
 * user's skills folder or an extension.
 */
export interface AvailableSkill {
  name: string;
  description: string;
  /** `user`: from the skills folder. `extension`: registered by one. */
  source: 'user' | 'extension';
  /** The folder of the skill, when it has one. */
  directory?: string;
  /** The instructions, without the frontmatter. */
  readInstructions: () => Promise<string>;
  /** The relative paths of the files that come with the skill. */
  listFiles: () => Promise<string[]>;
  /** One of those files. Rejects for a path the skill does not have. */
  readFile: (relativePath: string) => Promise<string>;
}

const SKILL_FILE = 'SKILL.md';
/** Folders are walked this deep for the files of a skill. */
const MAX_DEPTH = 4;
/** A skill lists at most this many files. */
const MAX_FILES = 200;

export function stripFrontmatter(content: string): string {
  const match = content.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/);
  return match ? content.slice(match[0].length).trim() : content.trim();
}

const readText = async (text: AiSkillText): Promise<string> =>
  typeof text === 'function' ? text() : text;

/** The files under a skill folder, as forward-slash relative paths. */
async function walkFiles(root: string): Promise<string[]> {
  const found: string[] = [];
  const walk = async (directory: string, depth: number): Promise<void> => {
    if (depth > MAX_DEPTH || found.length >= MAX_FILES) return;
    const entries = await fs
      .readdir(directory, { withFileTypes: true })
      .catch(() => []);
    // One after the other, so the list is in a stable order.
    await entries
      .sort((a, b) => a.name.localeCompare(b.name))
      .reduce(async (previous, entry) => {
        await previous;
        if (found.length >= MAX_FILES || entry.name.startsWith('.')) return;
        const absolute = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          await walk(absolute, depth + 1);
        } else if (entry.isFile()) {
          const relative = path
            .relative(root, absolute)
            .split(path.sep)
            .join('/');
          if (relative !== SKILL_FILE) found.push(relative);
        }
      }, Promise.resolve());
  };
  await walk(root, 0);
  return found;
}

/** The file of a skill folder a relative path names, kept inside the folder. */
function resolveInside(root: string, relativePath: string): string {
  const resolved = path.resolve(root, relativePath);
  const relative = path.relative(root, resolved);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`"${relativePath}" is not a file of this skill`);
  }
  return resolved;
}

const fromDirectory = (
  skill: Pick<AvailableSkill, 'name' | 'description' | 'source'>,
  directory: string,
): AvailableSkill => ({
  ...skill,
  directory,
  readInstructions: async () =>
    stripFrontmatter(
      await fs.readFile(path.join(directory, SKILL_FILE), 'utf-8'),
    ),
  listFiles: () => walkFiles(directory),
  readFile: async (relativePath) =>
    fs.readFile(resolveInside(directory, relativePath), 'utf-8'),
});

const fromRegistered = (skill: AiSkill): AvailableSkill => {
  const base = {
    name: skill.name,
    description: skill.description,
    source: 'extension' as const,
  };
  if (skill.directory && skill.content === undefined) {
    return fromDirectory(base, skill.directory);
  }
  const files = skill.files ?? {};
  return {
    ...base,
    directory: skill.directory,
    readInstructions: async () =>
      stripFrontmatter(await readText(skill.content ?? '')),
    listFiles: async () => Object.keys(files),
    readFile: async (relativePath) => {
      if (!Object.prototype.hasOwnProperty.call(files, relativePath)) {
        throw new Error(`"${relativePath}" is not a file of this skill`);
      }
      return readText(files[relativePath]);
    },
  };
};

const sameName = (a: string, b: string): boolean =>
  a.toLowerCase() === b.toLowerCase();

/**
 * The skills a chat is offered: the user's own (in every chat) and the ones
 * extensions added for the chat's scope. When two have the same name, the
 * user's skill is the one that counts. Without a scope, the skills of every
 * scope are listed.
 */
export async function listAvailableSkills(
  scope?: string,
): Promise<AvailableSkill[]> {
  const userSkills = (await discoverSkills()).map((skill) =>
    fromDirectory(
      { name: skill.name, description: skill.description, source: 'user' },
      skill.path,
    ),
  );
  const extensionSkills = listRegisteredSkills()
    .filter((skill) => !scope || !skill.scopes || skill.scopes.includes(scope))
    .filter(
      (skill) => !userSkills.some((taken) => sameName(taken.name, skill.name)),
    )
    .map(fromRegistered);
  return [...userSkills, ...extensionSkills];
}

/** The skill of a name among the ones a chat is offered. */
export const findSkill = (
  skills: ReadonlyArray<AvailableSkill>,
  name: string,
): AvailableSkill | undefined =>
  skills.find((skill) => sameName(skill.name, name));
