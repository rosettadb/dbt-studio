import { client } from '../../../extensionApi/studio/ipcClient';
import type { InstallResult } from '../../../extensionApi/studio/types';
import type { RosettaVersionInfo } from '../shared/rosettaCliTypes';

// Calls to the main half of the Rosetta CLI extension.

export const checkRosettaVersions = async (): Promise<RosettaVersionInfo> => {
  const { data } = await client.get<RosettaVersionInfo>(
    'version:rosetta:check',
  );
  return data;
};

export const installRosettaVersion = async (
  version: string,
): Promise<InstallResult> => {
  const { data } = await client.post<string, InstallResult>(
    'version:rosetta:install',
    version,
  );
  return data;
};

export const uninstallRosetta = async (): Promise<void> => {
  await client.get<void>('version:rosetta:uninstall');
};
