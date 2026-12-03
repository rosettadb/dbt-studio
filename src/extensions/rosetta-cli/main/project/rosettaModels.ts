/* eslint-disable no-restricted-syntax, no-await-in-loop */
import fs from 'fs';
import path from 'path';
import yaml from 'js-yaml';
import type { Project, Table } from '../../../../extensionApi/studioMain/types';

// What the Rosetta CLI generates into a project (`rosetta/<project>/`): the
// schema it extracted (model.yaml) and the dbt models, which Studio keeps in
// step with the project's own `models/` folder.

// Writes the mirrored copy; a folder that is not there is left alone.
async function writeMirror(filePath: string, content: string) {
  try {
    await fs.promises.writeFile(filePath, content, 'utf8');
  } catch {
    /* empty */
  }
}

async function copyRecursive(src: string, dest: string) {
  const entries = await fs.promises.readdir(src, { withFileTypes: true });

  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await fs.promises.mkdir(destPath, { recursive: true });
      await copyRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      await fs.promises.copyFile(srcPath, destPath);
    }
  }
}

export async function postRosettaDBTCopy(project: Project) {
  const baseRosettaDbtPath = path.join(project.path, 'rosetta', project.name);
  const modelYamlFilePath = path.join(baseRosettaDbtPath, 'model.yaml');
  const generatedModelsPath = path.join(baseRosettaDbtPath, 'dbt', 'models');
  const targetPath = path.join(project.path, 'models');

  if (fs.existsSync(targetPath)) {
    await fs.promises.rm(targetPath, {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 100,
    });
  }
  await fs.promises.mkdir(targetPath, { recursive: true });

  if (fs.existsSync(modelYamlFilePath)) {
    await fs.promises.copyFile(
      modelYamlFilePath,
      path.join(targetPath, 'model.yaml'),
    );
  }

  if (fs.existsSync(generatedModelsPath)) {
    await copyRecursive(generatedModelsPath, targetPath);
  }
}

export async function extractSchemaFromModelYaml(
  project: Project,
): Promise<Table[]> {
  const rosettaModelYamlPath = path.join(
    project.path,
    'rosetta',
    project.name,
    'model.yaml',
  );

  try {
    // If the file does not exist, return an empty list instead of throwing
    if (!fs.existsSync(rosettaModelYamlPath)) {
      return [];
    }

    const res = await fs.promises.readFile(rosettaModelYamlPath, 'utf8');
    const data = yaml.load(res) as { tables: Table[]; views: Table[] };
    const tables = data?.tables ?? [];
    const views = data?.views ?? [];
    return [...tables, ...views];
  } catch {
    // On any error (e.g. parse, permissions), fail gracefully
    return [];
  }
}

/**
 * A model saved in `models/` is saved in the generated copy under
 * `rosetta/<project>/dbt/models/` too, and the other way round, so the
 * Rosetta CLI and dbt keep working on the same SQL.
 */
export async function mirrorSavedModel(filePath: string): Promise<void> {
  if (!filePath.includes('/models/')) return;
  let content: string;
  try {
    content = await fs.promises.readFile(filePath, 'utf8');
  } catch {
    return;
  }
  if (filePath.includes('/rosetta/')) {
    try {
      const chunks = filePath.split('/dbt/models/');
      let part1 = chunks[0];
      const part2 = chunks[1];
      const projectName = part1.split('/').splice(-1)[0];
      part1 = part1.replace(`/rosetta/${projectName}`, '');
      const newPath = path.join(part1, 'models', part2);
      await writeMirror(newPath, content);
    } catch (_) {
      /* empty */
    }
    return;
  }
  try {
    const chunks = filePath.split('/models/');
    const part1 = chunks[0];
    const part2 = chunks[1];
    const projectName = part1.split('/').splice(-1)[0];
    const newPath = path.join(
      part1,
      'rosetta',
      projectName,
      'dbt',
      'models',
      part2,
    );
    await writeMirror(newPath, content);
  } catch (_) {
    /* empty */
  }
}
