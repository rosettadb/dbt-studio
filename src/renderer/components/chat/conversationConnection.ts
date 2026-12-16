/**
 * The connection a conversation last worked on, read from its tool calls:
 * the `connectionId` a call named, or the one its result reports. The
 * full-window chat is attached to no connection; this is what a statement
 * of one of its answers runs on.
 */
export const lastConnectionIdOf = (
  calls: ReadonlyArray<{ args?: unknown; result?: unknown }>,
): string | undefined => {
  const idOf = (value: unknown): string | undefined =>
    typeof value === 'string' && value.trim() ? value.trim() : undefined;

  for (let index = calls.length - 1; index >= 0; index -= 1) {
    const { args, result } = calls[index];
    const output = result as
      | { meta?: { connectionId?: unknown }; data?: { connectionId?: unknown } }
      | null
      | undefined;
    const id =
      idOf(
        (args as { connectionId?: unknown } | null | undefined)?.connectionId,
      ) ??
      idOf(output?.meta?.connectionId) ??
      idOf(output?.data?.connectionId);
    if (id) return id;
  }
  return undefined;
};
