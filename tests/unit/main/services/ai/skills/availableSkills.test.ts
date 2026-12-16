import fs from 'fs';
import os from 'os';
import path from 'path';
import { registerAiSkill } from '../../../../../../src/main/services/ai/skills/skillsRegistry';
import {
  findSkill,
  listAvailableSkills,
  stripFrontmatter,
} from '../../../../../../src/main/services/ai/skills/availableSkills';
import {
  SKILL_FILE_READ_CHARS,
  createLoadSkillTool,
  createReadSkillFileTool,
} from '../../../../../../src/main/services/ai/skills/loadSkillTool';
import { buildSkillsPrompt } from '../../../../../../src/main/services/ai/skills/skillsPrompt';
import { discoverSkills } from '../../../../../../src/main/services/ai/skills/skillsDiscovery';

// The user's skills folder is not under test: each test says what is in it.
jest.mock(
  '../../../../../../src/main/services/ai/skills/skillsDiscovery',
  () => ({ discoverSkills: jest.fn() }),
);

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-skills-'));

const writeSkillFolder = (name: string, body: string): string => {
  const directory = path.join(root, name);
  fs.mkdirSync(path.join(directory, 'reference'), { recursive: true });
  fs.writeFileSync(
    path.join(directory, 'SKILL.md'),
    `---\nname: ${name}\ndescription: about ${name}\n---\n\n${body}\n`,
  );
  fs.writeFileSync(path.join(directory, 'reference', 'api.md'), 'the api');
  fs.writeFileSync(path.join(directory, 'notes.txt'), 'some notes');
  return directory;
};

const names = (skills: ReadonlyArray<{ name: string }>): string[] =>
  skills.map((skill) => skill.name);

const execute = (tool: any, input: { name: string }) =>
  tool.execute(input, { toolCallId: 'call', messages: [] });

describe('the skills a chat is offered', () => {
  const removers: Array<() => void> = [];
  const add = (skill: Parameters<typeof registerAiSkill>[0]) => {
    removers.push(registerAiSkill(skill));
  };

  beforeEach(() => {
    jest.mocked(discoverSkills).mockResolvedValue([]);
  });

  afterEach(() => {
    removers.splice(0).forEach((remove) => remove());
  });

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('refuses a skill without a usable name, content, or a free name', () => {
    expect(() =>
      registerAiSkill({ name: 'Bad Name', description: 'x' }),
    ).toThrow('"Bad Name" is not a skill name');
    expect(() => registerAiSkill({ name: 'empty', description: 'x' })).toThrow(
      'The skill "empty" needs a directory or its content',
    );
    add({ name: 'taken', description: 'x', content: 'text' });
    expect(() =>
      registerAiSkill({ name: 'taken', description: 'y', content: 'other' }),
    ).toThrow('There already is a skill named "taken"');
  });

  it('offers a skill of an extension in every chat, or only in its scopes', async () => {
    add({ name: 'everywhere', description: 'x', content: 'text' });
    add({
      name: 'sql-only',
      description: 'x',
      content: 'text',
      scopes: ['sql'],
    });

    expect(names(await listAvailableSkills('sql'))).toEqual([
      'everywhere',
      'sql-only',
    ]);
    expect(names(await listAvailableSkills('notebooks'))).toEqual([
      'everywhere',
    ]);
    // Without a scope: every skill there is.
    expect(names(await listAvailableSkills())).toEqual([
      'everywhere',
      'sql-only',
    ]);
  });

  it('is gone again when the extension takes it back', async () => {
    const remove = registerAiSkill({
      name: 'short-lived',
      description: 'x',
      content: 'text',
    });
    expect(names(await listAvailableSkills('sql'))).toEqual(['short-lived']);
    remove();
    expect(await listAvailableSkills('sql')).toEqual([]);
  });

  it("lists the user's skills first, and uses the user's when names clash", async () => {
    const directory = writeSkillFolder('review', 'The user way.');
    jest
      .mocked(discoverSkills)
      .mockResolvedValue([
        { name: 'Review', description: 'mine', path: directory },
      ]);
    add({ name: 'review', description: 'theirs', content: 'Their way.' });
    add({ name: 'other', description: 'x', content: 'text' });

    const skills = await listAvailableSkills('project');

    expect(skills.map(({ name, source }) => `${source}:${name}`)).toEqual([
      'user:Review',
      'extension:other',
    ]);
    await expect(findSkill(skills, 'review')!.readInstructions()).resolves.toBe(
      'The user way.',
    );
  });

  it('reads a skill folder: instructions without frontmatter, files on request', async () => {
    const directory = writeSkillFolder('folder-skill', '# How\n\nDo it.');
    add({ name: 'folder-skill', description: 'x', directory });

    const [skill] = await listAvailableSkills('project');

    expect(skill.directory).toBe(directory);
    await expect(skill.readInstructions()).resolves.toBe('# How\n\nDo it.');
    await expect(skill.listFiles()).resolves.toEqual([
      'notes.txt',
      'reference/api.md',
    ]);
    await expect(skill.readFile('reference/api.md')).resolves.toBe('the api');
    // Nothing outside the folder of the skill.
    await expect(skill.readFile('../other/SKILL.md')).rejects.toThrow(
      'is not a file of this skill',
    );
  });

  it('reads the content and files an extension gives, also lazily', async () => {
    const readReference = jest.fn(async () => 'the reference');
    add({
      name: 'inline',
      description: 'x',
      content: () => '---\nname: inline\n---\nThe instructions.',
      files: { 'reference.md': readReference },
    });

    const [skill] = await listAvailableSkills('project');

    await expect(skill.readInstructions()).resolves.toBe('The instructions.');
    await expect(skill.listFiles()).resolves.toEqual(['reference.md']);
    // A file is not read before it is asked for.
    expect(readReference).not.toHaveBeenCalled();
    await expect(skill.readFile('reference.md')).resolves.toBe('the reference');
    await expect(skill.readFile('toString')).rejects.toThrow(
      '"toString" is not a file of this skill',
    );
  });

  it('strips frontmatter only when there is one', () => {
    expect(stripFrontmatter('---\nname: a\n---\n\nBody\n')).toBe('Body');
    expect(stripFrontmatter('Just text\n')).toBe('Just text');
  });

  it('loadSkill returns the instructions of an offered skill', async () => {
    const directory = writeSkillFolder('with-folder', 'From a folder.');
    add({ name: 'with-folder', description: 'x', directory });
    add({ name: 'plain', description: 'x', content: 'Plain text.' });
    const tool = createLoadSkillTool(await listAvailableSkills('project'));

    await expect(execute(tool, { name: 'plain' })).resolves.toEqual({
      content: 'Plain text.',
    });
    // The name is matched without regard to case.
    // With the files that come with it: named, not read.
    await expect(execute(tool, { name: 'With-Folder' })).resolves.toEqual({
      skillDirectory: directory,
      content: 'From a folder.',
      files: ['notes.txt', 'reference/api.md'],
    });
    await expect(execute(tool, { name: 'missing' })).resolves.toEqual({
      error: "Skill 'missing' not found.",
    });
  });

  it('loadSkill reports a skill whose instructions cannot be read', async () => {
    add({
      name: 'broken',
      description: 'x',
      content: () => {
        throw new Error('no such file');
      },
    });
    const tool = createLoadSkillTool(await listAvailableSkills('project'));

    await expect(execute(tool, { name: 'broken' })).resolves.toEqual({
      error: "Failed to load skill 'broken': no such file",
    });
  });

  it('readSkillFile reads a file of a skill when it is asked for', async () => {
    const directory = writeSkillFolder('with-files', 'See reference/api.md.');
    add({ name: 'with-files', description: 'x', directory });
    add({
      name: 'long-file',
      description: 'x',
      content: 'See big.md.',
      files: { 'big.md': 'a'.repeat(SKILL_FILE_READ_CHARS) + 'tail' },
    });
    const tool = createReadSkillFileTool(await listAvailableSkills('project'));
    const read = (input: { name: string; path: string; offset?: number }) =>
      (tool as any).execute(input, { toolCallId: 'call', messages: [] });

    await expect(
      read({ name: 'with-files', path: 'reference/api.md' }),
    ).resolves.toEqual({ path: 'reference/api.md', content: 'the api' });

    // A long file comes in parts.
    const first = await read({ name: 'long-file', path: 'big.md' });
    expect(first.content).toHaveLength(SKILL_FILE_READ_CHARS);
    expect(first).toMatchObject({
      totalCharacters: SKILL_FILE_READ_CHARS + 4,
      nextOffset: SKILL_FILE_READ_CHARS,
    });
    await expect(
      read({ name: 'long-file', path: 'big.md', offset: first.nextOffset }),
    ).resolves.toEqual({ path: 'big.md', content: 'tail' });

    // A wrong path names the files there are; nothing outside the skill.
    await expect(
      read({ name: 'with-files', path: '../../etc/passwd' }),
    ).resolves.toEqual({
      error: expect.stringContaining('is not a file of this skill'),
      files: ['notes.txt', 'reference/api.md'],
    });
    await expect(read({ name: 'missing', path: 'a.md' })).resolves.toEqual({
      error: "Skill 'missing' not found.",
    });
  });

  it('tells the model about the skills only when there are some', () => {
    expect(buildSkillsPrompt([])).toBe('');
    expect(
      buildSkillsPrompt([{ name: 'review', description: 'reviews code' }]),
    ).toContain('- review: reviews code');
  });
});
