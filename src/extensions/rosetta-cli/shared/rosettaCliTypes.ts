/** The Rosetta CLI releases, as the Rosetta CLI settings page lists them. */
export type RosettaVersionInfo = {
  currentVersion: string | null;
  currentPath: string | null;
  availableVersions: {
    version: string;
    releaseDate: string;
    isPrerelease: boolean;
    downloadUrl: string;
    isNewer: boolean;
    isOlder: boolean;
    releaseNotes?: string;
  }[];
  latestStable: string;
  latestPrerelease?: string;
};

/** What `installLatest` reports. */
export type RosettaInstallOutcome = {
  binaryPath: string;
  version: string;
  binDirectory: string;
  status: 'installed' | 'up-to-date';
};
