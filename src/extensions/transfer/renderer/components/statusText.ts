import type {
  TransferRun,
  TransferRunStatus,
  TransferTableProgress,
} from '../../shared/transferTypes';

type Tone = 'default' | 'info' | 'success' | 'warning' | 'error';

/** The few words a run's state is called in lists and headings. */
export const runStatusLabel = (run: TransferRun): string => {
  switch (run.status) {
    case 'preparing':
      return run.step === 'plan' ? 'Planning changes' : 'Reading source';
    case 'ready':
      return 'Ready to start';
    case 'running':
      return run.step === 'apply' ? 'Creating tables' : 'Copying rows';
    case 'completed':
      return run.summary && run.summary.failed > 0
        ? 'Finished with failures'
        : 'Finished';
    case 'failed':
      return 'Failed';
    case 'cancelled':
      return 'Stopped';
    default:
      return run.status;
  }
};

export const runStatusTone = (run: TransferRun): Tone => {
  const tones: Record<TransferRunStatus, Tone> = {
    preparing: 'info',
    ready: 'info',
    running: 'info',
    completed: run.summary && run.summary.failed > 0 ? 'warning' : 'success',
    failed: 'error',
    cancelled: 'default',
  };
  return tones[run.status];
};

const numbers = new Intl.NumberFormat();

export const formatRows = (rows: number): string => numbers.format(rows);

/** "1,000 of 2,500 rows", or what the table is doing when there is no count to show. */
export const tableProgressText = (table: TransferTableProgress): string => {
  switch (table.status) {
    case 'pending':
      return 'Waiting';
    case 'counting':
      return 'Counting rows…';
    case 'copying':
      return table.total === null
        ? `${formatRows(table.rows)} rows`
        : `${formatRows(table.rows)} of ${formatRows(table.total)} rows`;
    case 'copied':
      return `${formatRows(table.rows)} rows copied`;
    case 'skipped':
      return 'Skipped';
    case 'failed':
      return 'Failed';
    default:
      return '';
  }
};

/** When a run started, in the user's own date and time format. */
export const formatWhen = (timestamp: number): string =>
  new Date(timestamp).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

/** "42 s", "3 min 05 s": how long a run took. */
export const formatDuration = (milliseconds: number): string => {
  const seconds = Math.max(0, Math.round(milliseconds / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes} min ${String(seconds % 60).padStart(2, '0')} s`;
  }
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
};
