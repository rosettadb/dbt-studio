/* eslint-disable no-restricted-syntax, no-await-in-loop */
import fs from 'fs';
import path from 'path';
import yaml from 'js-yaml';
import SettingsService from '../../../../extensionApi/studioMain/settingsService';
import { createNewFolder } from '../../../../extensionApi/studioMain/projectFiles';

// The files of a dbt project that Studio creates, finds and keeps in step
// with the project's name: dbt_project.yml, the dbt folders, and the profile
// name in profiles.yml.

export async function copyDbtTemplateFiles(
  projectPath: string,
  projectName: string,
) {
  const targetPath = path.join(projectPath);
  const templatePath = (await SettingsService.loadSettings())
    .dbtSampleDirectory;

  // Copy template files excluding profiles.yml (will be generated when connection is configured)
  fs.cpSync(templatePath, targetPath, {
    recursive: true,
    filter: (source) => {
      // Exclude profiles.yml from template copy
      return !source.endsWith('profiles.yml');
    },
  });

  const dbtProjectYmlPath = path.join(targetPath, 'dbt_project.yml');
  const dbtProjectContent = fs.readFileSync(dbtProjectYmlPath, 'utf8');
  const updatedContent = dbtProjectContent.replace(
    /my_dbt_project/g,
    projectName,
  );
  fs.writeFileSync(dbtProjectYmlPath, updatedContent, 'utf8');
}

export async function createDbtTemplateFolderStructure(projectPath: string) {
  const dbtFoldersToCreate = [
    'analysis',
    'seeds',
    'macros',
    'models',
    'snapshots',
    'tests',
  ];
  for (const folderName of dbtFoldersToCreate) {
    await createNewFolder(projectPath, folderName);
  }
}

export async function createEmptyProfilesYml(
  projectPath: string,
  projectName: string,
) {
  const profilesYmlPath = path.join(projectPath, 'profiles.yml');

  const emptyProfilesConfig = {
    config: {
      send_anonymous_usage_stats: false,
      partial_parse: true,
    },
    [projectName]: {
      target: 'dev',
      outputs: {
        dev: {
          type: '',
          host: '',
          port: '',
          user: '',
          password: '',
          dbname: '',
          schema: '',
          _comment: 'Add your database connection details here',
          _example:
            'Example for PostgreSQL: type: postgres, host: localhost, port: 5432, user: your_username, password: your_password, dbname: your_database, schema: public',
        },
      },
    },
  };

  await fs.promises.writeFile(
    profilesYmlPath,
    yaml.dump(emptyProfilesConfig),
    'utf8',
  );
}

export async function updateProfilesYmlProjectName(
  projectPath: string,
  projectName: string,
) {
  const profilesYmlPath = path.join(projectPath, 'profiles.yml');

  try {
    const profilesYmlContent = await fs.promises.readFile(
      profilesYmlPath,
      'utf8',
    );
    const profilesYmlConfig = yaml.load(profilesYmlContent) as {
      [key: string]: {
        target: string;
        outputs: {
          [key: string]: any;
        };
      };
    };

    // Find the old profile name (any key that's not 'config')
    const oldProfileName = Object.keys(profilesYmlConfig).find(
      (key) => key !== 'config',
    );

    if (oldProfileName && oldProfileName !== projectName) {
      // Create new config with updated profile name
      const updatedConfig = {
        config: profilesYmlConfig.config,
        [projectName]: profilesYmlConfig[oldProfileName],
      };

      await fs.promises.writeFile(
        profilesYmlPath,
        yaml.dump(updatedConfig),
        'utf8',
      );
    }
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Failed to update profiles.yml:', error);
  }
}

export async function findDbtProjectDirectory(
  rootPath: string,
): Promise<string | null> {
  // First, check if the root directory itself is a dbt project
  const rootDbtProjectPath = path.join(rootPath, 'dbt_project.yml');
  if (fs.existsSync(rootDbtProjectPath)) {
    return rootPath;
  }

  // Search for dbt_project.yml in subdirectories
  const searchDbtProject = async (dir: string): Promise<string | null> => {
    try {
      const entries = await fs.promises.readdir(dir, { withFileTypes: true });

      for (const entry of entries) {
        if (entry.isDirectory()) {
          const subDir = path.join(dir, entry.name);
          const dbtProjectPath = path.join(subDir, 'dbt_project.yml');

          if (fs.existsSync(dbtProjectPath)) {
            return subDir;
          }

          // Recursively search subdirectories
          const found = await searchDbtProject(subDir);
          if (found) {
            return found;
          }
        }
      }
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Error searching directory:', error);
    }

    return null;
  };

  return searchDbtProject(rootPath);
}

/**
 * Find the actual dbt project root directory by searching for dbt_project.yml
 * Handles nested directory structures (e.g., from cloned repos or zips)
 * Recursively searches subdirectories
 */

export async function findDbtProjectRoot(
  startPath: string,
): Promise<string | null> {
  const searchRecursively = async (
    currentPath: string,
  ): Promise<string | null> => {
    try {
      const entries = fs.readdirSync(currentPath, { withFileTypes: true });

      // Check if dbt_project.yml exists in current directory
      const hasDbtProject = entries.some(
        (entry) => entry.isFile() && entry.name === 'dbt_project.yml',
      );

      if (hasDbtProject) {
        return currentPath;
      }

      // Search in subdirectories (skip hidden directories)
      // eslint-disable-next-line no-restricted-syntax
      for (const entry of entries) {
        if (entry.isDirectory() && !entry.name.startsWith('.')) {
          const subdirPath = path.join(currentPath, entry.name);
          // eslint-disable-next-line no-await-in-loop
          const result = await searchRecursively(subdirPath);
          if (result) {
            return result;
          }
        }
      }

      return null;
    } catch {
      // Handle permission errors or other issues
      return null;
    }
  };

  return searchRecursively(startPath);
}

export async function validateDbtProject(projectPath: string): Promise<{
  isValid: boolean;
  projectName?: string;
  errors: string[];
}> {
  const errors: string[] = [];
  let projectName: string | undefined;

  try {
    // Check if dbt_project.yml exists at root or in nested directory
    const dbtProjectPath = path.join(projectPath, 'dbt_project.yml');
    if (!fs.existsSync(dbtProjectPath)) {
      errors.push('dbt_project.yml file not found at expected location');
      return { isValid: false, errors };
    }

    // Parse and validate dbt_project.yml
    const fileContents = fs.readFileSync(dbtProjectPath, 'utf8');
    let dbtConfig;
    try {
      dbtConfig = yaml.load(fileContents) as { name?: string };
    } catch (err) {
      errors.push('Failed to parse dbt_project.yml');
      return { isValid: false, errors };
    }

    if (!dbtConfig?.name) {
      errors.push('Project name not found in dbt_project.yml');
      return { isValid: false, errors };
    }

    projectName = dbtConfig.name;

    // Check for common dbt directories (optional but recommended)
    const commonDirs = ['models', 'macros', 'tests', 'seeds'];
    const missingDirs = commonDirs.filter(
      (dir) => !fs.existsSync(path.join(projectPath, dir)),
    );

    if (missingDirs.length === commonDirs.length) {
      errors.push(
        'No common dbt directories found (models, macros, tests, seeds). This might not be a valid dbt project.',
      );
    }

    return { isValid: true, projectName, errors };
  } catch (error: unknown) {
    if (error instanceof Error) {
      errors.push(`Validation error: ${error.message}`);
    } else {
      errors.push('Validation error: Unknown error');
    }
    return { isValid: false, errors };
  }
}

// Helper function to recursively find dbt_project.yml
export async function findDbtProjectPath(
  rootPath: string,
): Promise<string | null> {
  async function searchRecursively(
    currentPath: string,
  ): Promise<string | null> {
    try {
      const entries = fs.readdirSync(currentPath, { withFileTypes: true });

      // Check if dbt_project.yml exists in current directory
      const hasDbtProject = entries.some(
        (entry) => entry.isFile() && entry.name === 'dbt_project.yml',
      );

      if (hasDbtProject) {
        return currentPath;
      }

      // Search in subdirectories
      // eslint-disable-next-line no-restricted-syntax
      for (const entry of entries) {
        if (entry.isDirectory() && !entry.name.startsWith('.')) {
          const subdirPath = path.join(currentPath, entry.name);
          // eslint-disable-next-line no-await-in-loop
          const result = await searchRecursively(subdirPath);
          if (result) {
            return result;
          }
        }
      }

      return null;
    } catch (error) {
      // Handle permission errors or other issues
      return null;
    }
  }

  return searchRecursively(rootPath);
}

/**
 * Writes `name` into dbt_project.yml as the project's name and profile.
 * Returns false when the file cannot be read.
 */
export async function setDbtProjectName(
  projectPath: string,
  name: string,
): Promise<boolean> {
  const dbtProjectYmlPath = path.join(projectPath, 'dbt_project.yml');
  await fs.promises.access(dbtProjectYmlPath);
  const content = await fs.promises.readFile(dbtProjectYmlPath, 'utf8');
  const parsed = yaml.load(content) as { name?: string; profile?: string };
  if (!parsed) return false;
  parsed.name = name;
  parsed.profile = name; // The profile matches the project name
  await fs.promises.writeFile(dbtProjectYmlPath, yaml.dump(parsed), 'utf8');
  return true;
}

/** The names of the environment variables the project's profiles.yml reads. */
export async function extractProfileEnvVars(
  projectPath: string,
): Promise<{ name: string; value?: string }[]> {
  const profilesPath = path.join(projectPath, 'profiles.yml');
  if (!fs.existsSync(profilesPath)) return [];

  const content = await fs.promises.readFile(profilesPath, 'utf8');
  const envVarRegex = /env_var\(\s*["']([^"']+)["']/g;
  const vars = new Set<string>();
  let match = envVarRegex.exec(content);
  while (match) {
    vars.add(match[1]);
    match = envVarRegex.exec(content);
  }

  return Array.from(vars)
    .sort()
    .map((name) => ({ name }));
}
