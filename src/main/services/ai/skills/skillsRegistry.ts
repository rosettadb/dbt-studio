/**
 * The skills extensions give the assistant, next to the ones the user keeps
 * in the skills folder.
 *
 * A skill is a named set of instructions the model loads only when a request
 * calls for it (`loadSkill`), so the instructions cost nothing until then.
 */

/** Text an extension gives as it is, or reads when it is asked for. */
export type AiSkillText = string | (() => string | Promise<string>);

export interface AiSkill {
  /**
   * Unique name, lowercase with dashes: `dbt-incremental-models`. It is
   * also the slash command of the skill (`/dbt-incremental-models`).
   */
  name: string;
  /** One line that tells the model when the skill helps. */
  description: string;
  /**
   * The chats the skill is offered in (`sql`, `notebooks`, …). Without it
   * the skill is offered in every chat.
   */
  scopes?: ReadonlyArray<string>;
  /**
   * A folder that holds `SKILL.md` and the files it refers to. Use this or
   * `content`.
   */
  directory?: string;
  /** The instructions themselves (the body of a `SKILL.md`). */
  content?: AiSkillText;
  /**
   * Files the instructions refer to, by relative path (`reference/api.md`).
   * They are read only when the model asks for one.
   */
  files?: Readonly<Record<string, AiSkillText>>;
}

const SKILL_NAME = /^[a-z0-9][a-z0-9-]*$/;

const skills = new Map<string, AiSkill>();

/**
 * Adds a skill. Returns the function that removes it again. A name that is
 * taken, or a skill with neither a folder nor instructions, is refused.
 */
export const registerAiSkill = (skill: AiSkill): (() => void) => {
  if (!SKILL_NAME.test(skill.name)) {
    throw new Error(
      `"${skill.name}" is not a skill name: use lowercase letters, digits and dashes`,
    );
  }
  if (skills.has(skill.name)) {
    throw new Error(`There already is a skill named "${skill.name}"`);
  }
  if (!skill.directory && skill.content === undefined) {
    throw new Error(
      `The skill "${skill.name}" needs a directory or its content`,
    );
  }
  skills.set(skill.name, skill);
  return () => {
    if (skills.get(skill.name) === skill) skills.delete(skill.name);
  };
};

/** The skills extensions added, in the order they were added. */
export const listRegisteredSkills = (): ReadonlyArray<AiSkill> =>
  Array.from(skills.values());
