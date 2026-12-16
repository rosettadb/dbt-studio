import { tool } from 'ai';
import { z } from 'zod';
import { findSkill, type AvailableSkill } from './availableSkills';

/** The most `readSkillFile` returns in one call. */
export const SKILL_FILE_READ_CHARS = 20_000;

/**
 * Creates the loadSkill tool for the skills a chat is offered. It returns
 * the instructions of a skill and the names of the files that come with
 * it; a file is read with `readSkillFile` only when the instructions call
 * for it.
 */
export function createLoadSkillTool(
  availableSkills: ReadonlyArray<AvailableSkill>,
) {
  return tool({
    description:
      'Load a skill to get specialized instructions. Use this when the user request matches an available skill.',
    inputSchema: z.object({
      name: z.string().describe('The skill name to load'),
    }),
    execute: async ({ name }) => {
      const skill = findSkill(availableSkills, name);

      if (!skill) return { error: `Skill '${name}' not found.` };

      try {
        const content = await skill.readInstructions();
        // A skill whose files cannot be listed is still its instructions.
        const files = await skill.listFiles().catch(() => []);
        return {
          // Where the files next to SKILL.md are, when the skill is a folder
          ...(skill.directory ? { skillDirectory: skill.directory } : {}),
          content,
          // Read one with readSkillFile when the instructions refer to it
          ...(files.length > 0 ? { files } : {}),
        };
      } catch (err: any) {
        return { error: `Failed to load skill '${name}': ${err.message}` };
      }
    },
  });
}

/**
 * Creates the readSkillFile tool: one of the files a skill comes with (a
 * reference, an example, a template), read when the skill's instructions
 * point to it.
 */
export function createReadSkillFileTool(
  availableSkills: ReadonlyArray<AvailableSkill>,
) {
  return tool({
    description:
      'Read a file that comes with a skill (loadSkill lists them as `files`). Use it when the instructions of a loaded skill refer to one of its files.',
    inputSchema: z.object({
      name: z.string().describe('The skill name'),
      path: z
        .string()
        .describe('The file, as loadSkill listed it: reference/api.md'),
      offset: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe('Character to start at, for a file that was cut off'),
    }),
    execute: async ({ name, path: filePath, offset }) => {
      const skill = findSkill(availableSkills, name);
      if (!skill) return { error: `Skill '${name}' not found.` };

      try {
        const text = await skill.readFile(filePath);
        const start = offset ?? 0;
        const end = start + SKILL_FILE_READ_CHARS;
        return {
          path: filePath,
          content: text.slice(start, end),
          ...(end < text.length
            ? { totalCharacters: text.length, nextOffset: end }
            : {}),
        };
      } catch (err: any) {
        return {
          error: `Failed to read '${filePath}' of skill '${name}': ${err.message}`,
          files: await skill.listFiles().catch(() => []),
        };
      }
    },
  });
}
