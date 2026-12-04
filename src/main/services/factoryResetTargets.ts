/**
 * What a factory reset deletes besides Studio's own data. An extension that
 * keeps files outside Studio's folders (a downloaded tool, for example) names
 * them here, so a reset leaves nothing of it behind.
 */
export interface FactoryResetTarget {
  /** What it is, for the message when it could not be deleted. */
  category: string;
  /** Absolute path of the file or folder to delete. */
  target: string;
}

export type FactoryResetTargetProvider = () =>
  | Promise<FactoryResetTarget[]>
  | FactoryResetTarget[];

const providers = new Set<FactoryResetTargetProvider>();

/** Adds a provider. Returns the function that removes it again. */
export const registerFactoryResetTargets = (
  provider: FactoryResetTargetProvider,
): (() => void) => {
  providers.add(provider);
  return () => {
    providers.delete(provider);
  };
};

/**
 * Everything the providers name. A provider that throws stops the reset
 * before anything was deleted: it found something it does not consider safe
 * to delete.
 */
export const collectFactoryResetTargets = async (): Promise<
  FactoryResetTarget[]
> => {
  const lists = await Promise.all(
    Array.from(providers).map(async (provider) => provider()),
  );
  return lists.flat();
};
