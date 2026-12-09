import React from 'react';
import type {
  SetupChoiceProps,
  SetupItem,
} from '../../../../extensionApi/renderer';
import { DbtMonoIcon } from '../../../../extensionApi/studio/dbtMonoIcon';
import {
  DBT_ADAPTER_PACKAGES,
  DBT_ADAPTER_PACKAGE_DESCRIPTIONS,
} from '../../shared/dbtAdapterPackages';
import * as dbtVersionsService from '../runtime/dbtVersions.service';
import { settingsServices } from '../../../../extensionApi/studio/services';
import {
  DBT_LINE_LABELS,
  DbtAdaptersChoice,
  DbtLine,
  DbtLineChoice,
  DbtVersionChoice,
  versionsOfLine,
} from './DbtSetupChoices';

const ADAPTERS = [
  { name: 'dbt-core', description: 'The core dbt™ package' },
  ...DBT_ADAPTER_PACKAGES.map((name) => ({
    name,
    description: DBT_ADAPTER_PACKAGE_DESCRIPTIONS[name],
  })),
];

type DbtSetupState = {
  dbtLine: DbtLine | null;
  // Stable dbt versions, newest first; null while they load.
  availableDbtVersions: string[] | null;
  chosenDbtVersions: Record<DbtLine, string | null>;
  selectedAdapters: string[];
};

const chosenVersionOf = (state: DbtSetupState): string | null =>
  state.dbtLine ? state.chosenDbtVersions[state.dbtLine] : null;

const isPythonReadyForDbtV2 = (pythonVersion?: string) => {
  const [major, minor] = (pythonVersion || '').split('.').map(Number);
  return major > 3 || (major === 3 && minor >= 11);
};

const LineChoice: React.FC<SetupChoiceProps<DbtSetupState>> = ({
  state,
  setState,
  onDone,
}) => (
  <DbtLineChoice
    dbtLine={state.dbtLine}
    onPick={(line) => {
      if (line === state.dbtLine) {
        onDone();
        return;
      }
      // A different line starts again with no version picked.
      setState((previous) => ({
        ...previous,
        dbtLine: line,
        chosenDbtVersions: { ...previous.chosenDbtVersions, [line]: null },
      }));
      onDone({ resetFollowing: true });
    }}
  />
);

const VersionChoice: React.FC<SetupChoiceProps<DbtSetupState>> = ({
  state,
  setState,
  onDone,
}) => {
  const { dbtLine } = state;
  if (!dbtLine) return null;
  return (
    <DbtVersionChoice
      dbtLine={dbtLine}
      availableVersions={state.availableDbtVersions}
      chosenVersion={chosenVersionOf(state)}
      onPick={(version) => {
        setState((previous) => ({
          ...previous,
          chosenDbtVersions: {
            ...previous.chosenDbtVersions,
            [dbtLine]: version,
          },
        }));
        onDone();
      }}
    />
  );
};

const AdaptersChoice: React.FC<SetupChoiceProps<DbtSetupState>> = ({
  state,
  setState,
}) => {
  if (!state.dbtLine) return null;
  return (
    <DbtAdaptersChoice
      dbtLine={state.dbtLine}
      adapters={ADAPTERS}
      selectedAdapters={state.selectedAdapters}
      setSelectedAdapters={(update) =>
        setState((previous) => ({
          ...previous,
          selectedAdapters:
            typeof update === 'function'
              ? update(previous.selectedAdapters)
              : update,
        }))
      }
    />
  );
};

const versionSummary = (state: DbtSetupState): string => {
  const chosenVersion = chosenVersionOf(state);
  if (!state.dbtLine || !chosenVersion) return 'Latest';
  return chosenVersion ===
    versionsOfLine(state.availableDbtVersions, state.dbtLine)[0]
    ? `${chosenVersion} (latest)`
    : chosenVersion;
};

const adaptersSummary = (state: DbtSetupState): string => {
  const adapterCount = ADAPTERS.length - 1;
  const selectedAdapterCount = state.selectedAdapters.length - 1;
  if (state.dbtLine === 'v2') return '5 built-in adapters';
  if (selectedAdapterCount === adapterCount) {
    return `All ${adapterCount} adapters`;
  }
  return `${selectedAdapterCount} of ${adapterCount} adapters`;
};

/**
 * Installs the chosen dbt and, for dbt 1.x, the chosen adapter packages.
 * `dbtVersion` is null when the version list couldn't load: the line's
 * latest is installed.
 */
const installDbt = async (
  dbtLine: DbtLine,
  dbtVersion: string | null,
  adapterPackages: string[],
  report: {
    detail: (text: string, progress?: number) => void;
    warning: (text: string) => void;
  },
): Promise<{ version?: string; path?: string }> => {
  const settings = await settingsServices.getSettings();
  if (!settings.pythonPath) {
    throw new Error('Python is not installed. Retry Python first.');
  }
  if (dbtLine === 'v2' && !isPythonReadyForDbtV2(settings.pythonVersion)) {
    throw new Error('dbt 2.x needs Python 3.11 or newer. Retry Python first.');
  }

  let targetVersion = dbtVersion;
  if (!targetVersion) {
    const major = dbtLine === 'v2' ? 2 : 1;
    const { versions } = await dbtVersionsService.listDbtCoreVersions({
      limit: 100,
    });
    targetVersion =
      versions.find(
        (item) =>
          item.isLatestStable && Number.parseInt(item.version, 10) === major,
      )?.version ?? null;
    if (!targetVersion) {
      throw new Error(`No stable dbt Core ${major}.x release is available.`);
    }
  }

  const total = adapterPackages.length + 1;
  report.detail(`Installing dbt Core ${targetVersion} (1 of ${total})`, 0);
  // Installs dbt-core for 1.x and dbt-oss for 2.x, and saves dbtPath and
  // dbtVersion to settings.
  const dbtResult = await dbtVersionsService.installPackageVersion({
    pythonPath: settings.pythonPath,
    packageName: 'dbt-core',
    version: targetVersion,
  });
  if (!dbtResult.ok) {
    throw new Error(dbtResult.error || 'dbt Core installation failed.');
  }

  const failedAdapters: string[] = [];
  // eslint-disable-next-line no-restricted-syntax
  for (const [index, packageName] of adapterPackages.entries()) {
    report.detail(
      `Installing ${packageName} (${index + 2} of ${total})`,
      ((index + 1) / total) * 100,
    );
    // eslint-disable-next-line no-await-in-loop
    const result = await dbtVersionsService.installLatestPackage({
      pythonPath: settings.pythonPath,
      packageName,
    });
    if (!result.ok) failedAdapters.push(packageName);
  }

  // The newest adapters can make pip move dbt-core to another version.
  // Report it, and keep the saved dbt version truthful.
  let { installedVersion } = dbtResult;
  if (adapterPackages.length > 0) {
    const installedDbt = await dbtVersionsService.getInstalledDbtCore();
    if (installedDbt.version && installedDbt.version !== installedVersion) {
      installedVersion = installedDbt.version;
      const latestSettings = await settingsServices.getSettings();
      await settingsServices.updateSettings({
        ...latestSettings,
        dbtVersion: installedVersion,
      });
      report.warning(`An adapter changed dbt to ${installedVersion}.`);
    }
  }

  if (failedAdapters.length > 0) {
    throw new Error(
      `dbt Core installed, but these adapters failed: ${failedAdapters.join(', ')}`,
    );
  }
  return { version: installedVersion, path: dbtResult.dbtPath };
};

/**
 * dbt in the first-run setup wizard: which dbt (1.x on Python or 2.x on
 * Rust), which version, and for 1.x which adapter packages; then the
 * install.
 */
export const dbtSetupItem: SetupItem<DbtSetupState> = {
  id: 'dbt',
  order: 100,
  initialState: {
    dbtLine: null,
    availableDbtVersions: null,
    chosenDbtVersions: { v1: null, v2: null },
    selectedAdapters: ADAPTERS.map((a) => a.name),
  },
  load: (setState) => {
    const setVersions = (availableDbtVersions: string[]) =>
      setState((previous) => ({ ...previous, availableDbtVersions }));
    const loadDbtVersions = async () => {
      try {
        // Stable only (the default), newest first. Nothing is pre-picked:
        // the person chooses the version themselves.
        const { versions } = await dbtVersionsService.listDbtCoreVersions({
          limit: 100,
        });
        setVersions(versions.map((item) => item.version));
      } catch {
        // No list (e.g. offline): the version step offers "Latest" and the
        // install step looks the latest version up itself.
        setVersions([]);
      }
    };
    loadDbtVersions();
  },
  choices: [
    {
      id: 'line',
      title: () => 'Which dbt™ version would you like to install?',
      doneTitle: 'dbt version',
      summary: (state) => (state.dbtLine ? DBT_LINE_LABELS[state.dbtLine] : ''),
      Component: LineChoice,
    },
    {
      id: 'version',
      title: (state) =>
        state.dbtLine
          ? `Which version of ${DBT_LINE_LABELS[state.dbtLine]}?`
          : 'Version',
      doneTitle: 'Version',
      summary: versionSummary,
      Component: VersionChoice,
    },
    {
      id: 'adapters',
      title: () => 'Adapters',
      doneTitle: 'Adapters',
      summary: adaptersSummary,
      Component: AdaptersChoice,
      continueButton: true,
    },
  ],
  install: (state) => {
    const { dbtLine } = state;
    if (!dbtLine) return null;
    const dbtVersion = chosenVersionOf(state);
    const adapterPackages =
      dbtLine === 'v1'
        ? state.selectedAdapters.filter((a) => a !== 'dbt-core')
        : [];
    const dbtLabel = `dbt ${dbtVersion ?? (dbtLine === 'v1' ? '1.x' : '2.x')}`;
    return {
      label:
        dbtLine === 'v1'
          ? `${dbtLabel} and ${adapterPackages.length} adapters`
          : `${dbtLabel} with built-in adapters`,
      icon: <DbtMonoIcon fontSize="small" />,
      run: (report) => installDbt(dbtLine, dbtVersion, adapterPackages, report),
    };
  },
  // dbt 2.x runs on Python 3.11 or newer.
  pythonRequirement: (state) =>
    state.dbtLine === 'v2' ? { minMinor: 11, neededBy: 'dbt 2.x' } : null,
};
