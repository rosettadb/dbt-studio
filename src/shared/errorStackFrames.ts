/**
 * The lines of a stack that say where an error happened, without its message:
 * that one can hold names of the user. Undefined when the two can't be told
 * apart, for example because the message was changed later.
 */
export const getErrorStackFrames = ({
  message,
  stack,
}: {
  message?: unknown;
  stack?: unknown;
}): string | undefined => {
  if (typeof stack !== 'string') return undefined;
  const text = String(message ?? '');
  const start = stack.indexOf(`${text}\n`);
  // Only the name of the error may come before it, like "TypeError: ".
  if (start < 0 || !/^[^:\n]*(: )?$/.test(stack.slice(0, start))) {
    return undefined;
  }
  const frames = stack.slice(start + text.length);
  const isOnlyFrames = frames
    .split('\n')
    .every((line) => line.trim() === '' || /^ +at /.test(line));
  return isOnlyFrames ? frames : undefined;
};
