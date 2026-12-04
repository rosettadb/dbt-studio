import React from 'react';
import { toast } from 'react-toastify';
import {
  useGetSettings,
  useUpdateSettings,
} from '../../../../extensionApi/studio/controllers';
import type { SettingsType } from '../../../../extensionApi/studio/types';
import { DbtSettings } from './DbtSettings';

const EMPTY_SETTINGS: SettingsType = {
  rosettaPath: '',
  rosettaVersion: '',
  projectsDirectory: '',
  dbtPath: '',
  dbtVersion: '',
  dbtSampleDirectory: '',
  sampleRosettaMainConf: '',
  pythonPath: '',
  pythonVersion: '',
  pythonBinary: '',
};

/**
 * Settings → dbt™ Core. Holds the settings the page shows and saves the
 * ones an install changes (where dbt is and which version it is).
 */
export const DbtSettingsPage: React.FC = () => {
  const { data: settings } = useGetSettings();
  const { mutateAsync: updateSettingsAsync } = useUpdateSettings({
    onSuccess: () => {
      toast.success('Settings successfully updated!');
    },
  });
  const [localSettings, setLocalSettings] =
    React.useState<SettingsType>(EMPTY_SETTINGS);

  // Mirrors localSettings synchronously so back-to-back saves (dbtPath then
  // dbtVersion right after an install) each build on the other's update
  // instead of racing against stale React state.
  const localSettingsRef = React.useRef<SettingsType>(localSettings);

  React.useEffect(() => {
    localSettingsRef.current = localSettings;
  }, [localSettings]);

  React.useEffect(() => {
    if (settings) setLocalSettings(settings);
  }, [settings]);

  const saveSetting = async (name: string, value: string) => {
    const previousSettings = localSettingsRef.current;
    const newSettings = { ...previousSettings, [name]: value };
    localSettingsRef.current = newSettings;
    setLocalSettings(newSettings);
    try {
      await updateSettingsAsync(newSettings);
    } catch (error) {
      localSettingsRef.current = previousSettings;
      setLocalSettings(previousSettings);
      toast.error(
        error instanceof Error ? error.message : 'Failed to save settings',
      );
      throw error;
    }
  };

  return (
    <DbtSettings settings={localSettings} onInstallDbtSave={saveSetting} />
  );
};
