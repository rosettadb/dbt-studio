import path from 'path';
import SettingsService from '../../../../extensionApi/studioMain/settingsService';

/**
 * Where the dbt of Studio's managed Python environment is: next to its
 * Python, whether or not a dbt is installed there yet.
 */
export const getDbtExecutablePath = async (): Promise<string> => {
  const settings = await SettingsService.loadSettings();
  return path.join(
    path.dirname(settings.pythonPath),
    process.platform === 'win32' ? 'dbt.exe' : 'dbt',
  );
};
