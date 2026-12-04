/**
 * The installed dbt, as the assistant's memory records it. The dbt
 * extension provides it; while there is no provider, no dbt is recorded.
 */
export interface DbtRuntimeEvidence {
  version: string | null;
  /** The package is the open-source dbt (not the proprietary `dbt`). */
  isDbtCorePackage: boolean;
  /** `dbt --version` ran and reported this version. */
  isExecutableVerified: boolean;
}

type Provider = () => Promise<DbtRuntimeEvidence>;

let provider: Provider | null = null;

/** Sets the provider. Returns the function that removes it again. */
export const registerDbtRuntimeEvidenceProvider = (
  next: Provider,
): (() => void) => {
  provider = next;
  return () => {
    if (provider === next) provider = null;
  };
};

export const collectDbtRuntimeEvidence = (): Promise<DbtRuntimeEvidence> =>
  provider
    ? provider()
    : Promise.resolve({
        version: null,
        isDbtCorePackage: false,
        isExecutableVerified: false,
      });
