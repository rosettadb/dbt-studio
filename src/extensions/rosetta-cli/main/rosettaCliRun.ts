import { spawn } from 'child_process';
import fs from 'fs';
import type {
  RosettaCliRun,
  RosettaCliRunOptions,
} from '../../../extensionApi/rosettaCli';

/** How long a stopped CLI gets to end by itself before it is killed. */
const STOP_GRACE_MS = 5000;

/**
 * What to start for the binary Studio's settings point at. On Windows the
 * release has `rosetta.bat` next to the shell script, and a batch file only
 * starts through a shell.
 */
const launcherOf = (
  executablePath: string,
): { command: string; shell: boolean } => {
  if (process.platform !== 'win32') {
    return { command: executablePath, shell: false };
  }
  const batchFile = executablePath.toLowerCase().endsWith('.bat')
    ? executablePath
    : `${executablePath}.bat`;
  return fs.existsSync(batchFile)
    ? { command: `"${batchFile}"`, shell: true }
    : { command: executablePath, shell: false };
};

/**
 * Splits what a stream delivers into lines. A chunk can end in the middle
 * of a line; the rest is kept until its end arrives.
 */
const lineSplitter = (onLine: (line: string) => void) => {
  let rest = '';
  return {
    push: (chunk: Buffer | string) => {
      const parts = (rest + chunk.toString()).split(/\r?\n/);
      rest = parts.pop() ?? '';
      parts.forEach(onLine);
    },
    end: () => {
      if (rest) onLine(rest);
      rest = '';
    },
  };
};

/** Starts the CLI at `executablePath` with `args` and reports its lines. */
export const runRosettaCli = (
  executablePath: string,
  args: string[],
  options: RosettaCliRunOptions,
): RosettaCliRun => {
  const { command, shell } = launcherOf(executablePath);
  let stopped = false;
  let ended = false;
  let killTimer: ReturnType<typeof setTimeout> | undefined;

  const child = spawn(command, args, {
    cwd: options.cwd,
    env: { ...process.env, ...options.env },
    shell,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const result = new Promise<{
    code: number | null;
    stopped: boolean;
    error?: string;
  }>((resolve) => {
    const stdout = lineSplitter((line) => options.onLine?.(line, 'stdout'));
    const stderr = lineSplitter((line) => options.onLine?.(line, 'stderr'));
    child.stdout?.on('data', stdout.push);
    child.stderr?.on('data', stderr.push);
    const finish = (outcome: { code: number | null; error?: string }) => {
      if (ended) return;
      ended = true;
      if (killTimer) clearTimeout(killTimer);
      stdout.end();
      stderr.end();
      resolve({ ...outcome, stopped });
    };
    // Could not be started at all (the binary is gone, no permission).
    child.on('error', (error) => finish({ code: null, error: error.message }));
    // `close` comes after both streams delivered everything.
    child.on('close', (code) => finish({ code }));
  });

  const stop = () => {
    if (ended || stopped) return;
    stopped = true;
    if (process.platform === 'win32' && child.pid) {
      // The batch file started Java as a child of its own.
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      }).on('error', () => child.kill());
      return;
    }
    child.kill('SIGTERM');
    killTimer = setTimeout(() => {
      if (!ended) child.kill('SIGKILL');
    }, STOP_GRACE_MS);
  };

  return { result, stop };
};
