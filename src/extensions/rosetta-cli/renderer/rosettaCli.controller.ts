import {
  useMutation,
  useQueryClient,
  type UseMutationOptions,
  type UseMutationResult,
} from 'react-query';
import { QUERY_KEYS } from '../../../extensionApi/studio/queryKeys';
import type {
  CustomError,
  InstallResult,
} from '../../../extensionApi/studio/types';
import type { RosettaVersionInfo } from '../shared/rosettaCliTypes';
import {
  checkRosettaVersions,
  installRosettaVersion,
  uninstallRosetta,
} from './rosettaCli.service';

export const useCheckRosettaVersions = (
  customOptions?: UseMutationOptions<RosettaVersionInfo, CustomError, void>,
): UseMutationResult<RosettaVersionInfo, CustomError, void> =>
  useMutation({
    mutationFn: async () => checkRosettaVersions(),
    onSuccess: (...args) => {
      customOptions?.onSuccess?.(...args);
    },
    onError: (...args) => {
      customOptions?.onError?.(...args);
    },
  });

export const useInstallRosettaVersion = (
  customOptions?: UseMutationOptions<InstallResult, CustomError, string>,
): UseMutationResult<InstallResult, CustomError, string> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (version: string) => installRosettaVersion(version),
    onSuccess: async (...args) => {
      // Where the CLI is installed is part of Studio's settings.
      await queryClient.invalidateQueries([QUERY_KEYS.GET_SETTINGS]);
      customOptions?.onSuccess?.(...args);
    },
    onError: (...args) => {
      customOptions?.onError?.(...args);
    },
  });
};

export const useUninstallRosetta = (
  customOptions?: UseMutationOptions<void, CustomError, void>,
): UseMutationResult<void, CustomError, void> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => uninstallRosetta(),
    onSuccess: async (...args) => {
      await queryClient.invalidateQueries([QUERY_KEYS.GET_SETTINGS]);
      customOptions?.onSuccess?.(...args);
    },
    onError: (...args) => {
      customOptions?.onError?.(...args);
    },
  });
};
