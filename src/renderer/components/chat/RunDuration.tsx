import React from 'react';

/**
 * How long an agent run took, or has been going: `8s`, `1m 23s`, `1h 2m 3s`.
 * Counts whole seconds; a run under a second reads `0s`.
 */
export const formatRunDuration = (durationMs: number): string => {
  const totalSeconds = Math.max(0, Math.floor(durationMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
};

/**
 * The time since `startedAt` (a `Date.now()` value), counting up every
 * second. It reads the clock on every tick, so it stays right after the
 * chat was off screen for a while.
 */
export const RunElapsed: React.FC<{ startedAt: number }> = ({ startedAt }) => {
  const [now, setNow] = React.useState(() => Date.now());

  React.useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [startedAt]);

  return <>{formatRunDuration(now - startedAt)}</>;
};
