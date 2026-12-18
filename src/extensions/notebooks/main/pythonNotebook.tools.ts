/**
 * Python notebook agent tools
 *
 * The Notebooks agent's tools for Python notebooks. Each works on the
 * notebook its call names, else on the one the tools were built for, else on
 * the one the chat has open. Reads, edits and runs go to the editor while
 * the notebook is open in the chat's window (it owns the cells) and to the
 * stored notebook otherwise; variables and packages go to the kernel and env
 * services. Dependencies are injected (`createPythonNotebookToolDeps` builds
 * the real ones) so tests pass fakes.
 *
 * Approval (classifyAgentRun): read-only SQL runs without asking; SQL that
 * changes data, Python with detected shell commands, other Python and
 * package installs ask. Every prompt offers "Allow for this chat": for
 * plain Python that grant covers any Python in the chat; for SQL that
 * changes data, for shell commands and for installs it covers the same kind
 * of run in the same notebook. Nothing asks while Autopilot is on in the
 * chat (TerminalConfirmGate).
 */

import { tool } from 'ai';
import { z } from 'zod';
import AgentService from '../../../extensionApi/studioMain/agentService';
import { NotebookAgentBridge } from './notebookAgentBridge';
import NotebookEnvService from './notebookEnv.service';
import NotebookKernelService from './notebookKernel.service';
import { truncateToolResult } from '../../../extensionApi/studioMain/tokenEstimator';
import { TerminalConfirmGate } from '../../../extensionApi/studioMain/terminalConfirmGate';
import { isReadOnlySql } from '../../../extensionApi/studioMain/sqlTools';
import {
  NO_NOTEBOOK,
  notebookIdInputs,
  requireNotebookTarget,
  resolveNotebookIds,
  type NotebookIds,
  type NotebookTarget,
} from './notebookTarget';
import type {
  AgentCellSource,
  PythonCellType,
  PythonNotebookAgentArgs,
  PythonNotebookAgentOp,
  PythonNotebookAgentResult,
} from '../../../extensionApi/studioMain/pythonNotebooksTypes';
import { ENV_CREATING_REASON } from '../shared/pythonCells';

/** "Allow for this chat" scope for plain Python runs. */
export const PYTHON_RUN_ALLOW_SCOPE = 'notebook-python';

const DEFAULT_WAIT_SECONDS = 120;
const MAX_WAIT_SECONDS = 600;
/** Extra time for the bridge round trip on top of the run wait. */
const BRIDGE_GRACE_MS = 15_000;
const NAME_LOOKUP_TIMEOUT_MS = 3_000;
const APPROVAL_PREVIEW_LINES = 40;
const DEFAULT_MAX_OUTPUT_TOKENS = 4000;
const RESULT_MAX_OUTPUT_TOKENS = 5000;
const INSTALL_LOG_TAIL_CHARS = 1_500;
/** How often a run waiting for the kernel queue checks it again. */
const QUEUE_POLL_MS = 250;
/** How often a run waiting for a new environment checks it again. */
const ENV_POLL_MS = 1_000;
const QUEUE_TIMEOUT_MESSAGE =
  "Other cells are still running, so this cell wasn't started. Try again later.";
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

export interface PythonNotebookToolDeps {
  /**
   * One op on a notebook: on its editor when it is open in the chat's
   * window, on the stored notebook otherwise.
   */
  request<K extends PythonNotebookAgentOp>(
    target: NotebookTarget,
    op: K,
    args: PythonNotebookAgentArgs<K>,
    timeoutMs?: number,
  ): Promise<PythonNotebookAgentResult<K>>;
  /** Ask the user to allow a command; resolves true when allowed. */
  confirm(opts: {
    toolName: string;
    command: string;
    cwd: string;
    allowScope?: string;
  }): Promise<boolean>;
  /**
   * The notebook a call works on: the ids it names, else the ones the tools
   * were built for, else what the chat has open.
   */
  ids(input: NotebookIds): NotebookIds;
  kernel: Pick<
    typeof NotebookKernelService,
    'inspect' | 'getStatus' | 'interrupt'
  >;
  env: Pick<typeof NotebookEnvService, 'listPackages' | 'installPackages'>;
}

export function createPythonNotebookToolDeps(
  conversationId: number,
  defaults: NotebookIds = {},
): PythonNotebookToolDeps {
  return {
    request<K extends PythonNotebookAgentOp>(
      target: NotebookTarget,
      op: K,
      args: PythonNotebookAgentArgs<K>,
      timeoutMs?: number,
    ) {
      return NotebookAgentBridge.requestPythonNotebook(
        conversationId,
        target,
        op,
        args,
        timeoutMs,
      );
    },
    async confirm({ toolName, command, cwd, allowScope }) {
      const context = AgentService.getAgentContext(conversationId);
      if (!context) return false;
      return TerminalConfirmGate.request({
        event: context.event,
        conversationId,
        toolName,
        command,
        cwd,
        allowScope,
      });
    },
    ids: (input) => resolveNotebookIds(conversationId, defaults, input),
    kernel: NotebookKernelService,
    env: NotebookEnvService,
  };
}

/* ------------------------------------------------------------------ */
/* Run approval                                                         */
/* ------------------------------------------------------------------ */

const LINE_MAGIC = /^%(pip|conda|system|sx|sc|run|rehashx|alias)\b/;
// Ends with (?=\s|$), not \b: \b never matches after `!`.
const CELL_MAGIC =
  /^%%(!|bash|sh|script|system|writefile|file|perl|ruby|python[23]?|pypy)(?=\s|$)/;
const ASSIGNED_SHELL = /=\s*(!(?!=)|%(sx|sc|system)\b)/;
const IPYTHON_SYSTEM = /get_ipython\(\)\s*\.\s*(system|getoutput)\s*\(/;
/**
 * IPython's default shell aliases, run through automagic (`rm -rf data`).
 * Not when the next character makes the line Python (`ls = []`, `cat(x)`).
 */
const SHELL_ALIAS =
  /^%?(rm|rmdir|mv|cp|mkdir|cat|ls|ll|lf|lk|ldir|lx)(?:$|\s+(?![\s=([.,:]|[-+*/%&|^<>]=))/;
/** Python calls that start other programs. */
const PROCESS_CALL =
  /\b(os\.(system|popen|exec\w*|spawn\w*|posix_spawn\w*)|pty\.spawn)\s*\(|\bsubprocess\b/;

/**
 * Lines of a Python cell that run shell commands or other programs: `!cmd`,
 * `x = !cmd`, shell and script magics, IPython's shell aliases,
 * get_ipython().system, os.system / subprocess. Detection is best effort;
 * the per-chat approval is the real control.
 */
export function findShellCommands(source: string): string[] {
  return source
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => {
      if (!line || line.startsWith('#')) return false;
      if (line.startsWith('!') && !line.startsWith('!=')) return true;
      return (
        LINE_MAGIC.test(line) ||
        CELL_MAGIC.test(line) ||
        ASSIGNED_SHELL.test(line) ||
        IPYTHON_SYSTEM.test(line) ||
        SHELL_ALIAS.test(line) ||
        PROCESS_CALL.test(line)
      );
    });
}

export interface AgentRunApproval {
  ask: 'never' | 'always' | 'once-per-chat';
  reason: 'markdown' | 'read-only-sql' | 'mutation-sql' | 'shell' | 'python';
  shellLines: string[];
}

export function classifyAgentRun(cell: {
  type: PythonCellType;
  source: string;
}): AgentRunApproval {
  if (cell.type === 'markdown') {
    return { ask: 'never', reason: 'markdown', shellLines: [] };
  }
  if (cell.type === 'sql') {
    return isReadOnlySql(cell.source)
      ? { ask: 'never', reason: 'read-only-sql', shellLines: [] }
      : { ask: 'always', reason: 'mutation-sql', shellLines: [] };
  }
  const shellLines = findShellCommands(cell.source);
  return shellLines.length > 0
    ? { ask: 'always', reason: 'shell', shellLines }
    : { ask: 'once-per-chat', reason: 'python', shellLines: [] };
}

/** Says what "Allow for this chat" covers. */
export const PYTHON_GRANT_NOTE =
  'Allow for this chat lets the agent run any Python in this chat without asking, including code that reads and writes files.';
export const SHELL_GRANT_NOTE =
  'Allow for this chat lets the agent run cells with shell commands in this notebook without asking, for the rest of this chat.';
export const SQL_GRANT_NOTE =
  'Allow for this chat lets the agent run SQL that changes data from this notebook without asking, for the rest of this chat.';

function sourcePreview(source: string): string {
  const lines = source.split('\n');
  const shown = lines.slice(0, APPROVAL_PREVIEW_LINES).join('\n');
  const more = lines.length - APPROVAL_PREVIEW_LINES;
  return more > 0 ? `${shown}\n… ${more} more lines` : shown;
}

function approvalCommand(
  cell: AgentCellSource,
  approval: AgentRunApproval,
): string {
  const where = `cell ${cell.index} in "${cell.notebookName}"`;
  const preview = sourcePreview(cell.source);
  if (approval.reason === 'mutation-sql') {
    return `⚠️ Run SQL ${where}. It modifies your database:\n\n${preview}\n\n${SQL_GRANT_NOTE}`;
  }
  if (approval.reason === 'shell') {
    return `Run Python ${where}. It runs shell commands or other programs:\n${approval.shellLines.join('\n')}\n\nCell source:\n${preview}\n\n${SHELL_GRANT_NOTE}`;
  }
  return `Run Python ${where}:\n\n${preview}\n\n${PYTHON_GRANT_NOTE}`;
}

/* ------------------------------------------------------------------ */
/* Result envelopes                                                     */
/* ------------------------------------------------------------------ */

type Meta = Record<string, unknown>;

// `toolMs` (not `duration`): how long the tool call took. Models read a
// plain `duration` as the cell's run time.

function ok(
  data: unknown,
  startedAt: number,
  maxTokens = DEFAULT_MAX_OUTPUT_TOKENS,
  meta: Meta = {},
) {
  const raw = JSON.stringify(data);
  const output = truncateToolResult(raw, maxTokens);
  const toolMs = Date.now() - startedAt;
  return output === raw
    ? { ok: true, data, meta: { toolMs, ...meta } }
    : { ok: true, output, meta: { toolMs, truncated: true, ...meta } };
}

function fail(
  error: unknown,
  startedAt: number,
  fallback: string,
  meta: Meta = {},
) {
  let message = fallback;
  if (error instanceof Error) message = error.message;
  else if (typeof error === 'string' && error) message = error;
  return {
    ok: false,
    error: message,
    meta: { toolMs: Date.now() - startedAt, ...meta },
  };
}

type RaceOutcome<T> = { aborted: true } | { aborted: false; value: T };

function raceAbort<T>(
  promise: Promise<T>,
  signal?: AbortSignal,
): Promise<RaceOutcome<T>> {
  if (!signal) return promise.then((value) => ({ aborted: false, value }));
  if (signal.aborted) return Promise.resolve({ aborted: true });
  return new Promise<RaceOutcome<T>>((resolve, reject) => {
    const onAbort = () => resolve({ aborted: true });
    signal.addEventListener('abort', onAbort, { once: true });
    promise
      .then((value) => {
        signal.removeEventListener('abort', onAbort);
        resolve({ aborted: false, value });
        return undefined;
      })
      .catch((error) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      });
  });
}

/**
 * Resolves 'empty' once `isEmpty()` holds, checking every QUEUE_POLL_MS;
 * 'timeout' after `timeoutMs`; 'aborted' when `signal` fires.
 */
function waitForEmptyQueue(
  isEmpty: () => boolean,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<'empty' | 'timeout' | 'aborted'> {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onAbort = () => {
      if (timer) clearTimeout(timer);
      resolve('aborted');
    };
    const finish = (outcome: 'empty' | 'timeout' | 'aborted') => {
      signal?.removeEventListener('abort', onAbort);
      resolve(outcome);
    };
    const check = () => {
      if (signal?.aborted) {
        finish('aborted');
        return;
      }
      if (isEmpty()) {
        finish('empty');
        return;
      }
      const left = deadline - Date.now();
      if (left <= 0) {
        finish('timeout');
        return;
      }
      timer = setTimeout(check, Math.min(QUEUE_POLL_MS, left));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    check();
  });
}

/* ------------------------------------------------------------------ */
/* Tools                                                                */
/* ------------------------------------------------------------------ */

export function createPythonNotebookTools(
  conversationId: number,
  defaults: NotebookIds = {},
  deps: PythonNotebookToolDeps = createPythonNotebookToolDeps(
    conversationId,
    defaults,
  ),
) {
  /** Both ids of the notebook a call works on; throws when one is missing. */
  const targetOf = (input: NotebookIds): NotebookTarget =>
    requireNotebookTarget(deps.ids(input));

  const notebookName = async (input: NotebookIds): Promise<string> => {
    try {
      const state = await deps.request(
        targetOf(input),
        'state',
        {},
        NAME_LOOKUP_TIMEOUT_MS,
      );
      return state.name;
    } catch {
      return 'this notebook';
    }
  };

  return {
    notebooks_get_state: tool({
      description:
        'Get the live state of the Python notebook: name, Python version, environment and kernel status, and every cell with its id, 1-based position, type (code, sql, markdown), SQL result variable, first line, run status and a one-line output label. Call this first; the other notebook tools take cell ids from it.',
      inputSchema: z.object({ ...notebookIdInputs }),
      execute: async (ids) => {
        const startedAt = Date.now();
        try {
          return ok(await deps.request(targetOf(ids), 'state', {}), startedAt);
        } catch (error) {
          return fail(error, startedAt, 'Failed to get notebook state');
        }
      },
    }),

    notebooks_cell_read: tool({
      description:
        "Read one cell's full source by cell id, with its type, position and, for SQL cells, the DataFrame variable that receives the result.",
      inputSchema: z.object({
        cellId: z.string().describe('Cell id from notebooks_get_state'),
        ...notebookIdInputs,
      }),
      execute: async ({ cellId, ...ids }) => {
        const startedAt = Date.now();
        try {
          return ok(
            await deps.request(targetOf(ids), 'cell-read', { cellId }),
            startedAt,
          );
        } catch (error) {
          return fail(error, startedAt, 'Failed to read cell');
        }
      },
    }),

    notebooks_cell_result: tool({
      description:
        "Get a cell's run status and outputs: stdout and stderr, errors with traceback, DataFrame previews (columns, dtypes, first 10 rows and total size) and text results. Images are reported but not included. Use it to check a cell that notebooks_cell_run reported as finished: false.",
      inputSchema: z.object({
        cellId: z.string().describe('Cell id from notebooks_get_state'),
        ...notebookIdInputs,
      }),
      execute: async ({ cellId, ...ids }) => {
        const startedAt = Date.now();
        try {
          return ok(
            await deps.request(targetOf(ids), 'cell-result', { cellId }),
            startedAt,
            RESULT_MAX_OUTPUT_TOKENS,
          );
        } catch (error) {
          return fail(error, startedAt, 'Failed to get cell result');
        }
      },
    }),

    notebooks_variables: tool({
      description:
        "List the variables in the notebook's running kernel with their type and size (DataFrame rows × cols, Series length, …), or pass `name` for one variable's detail: DataFrame columns, dtypes, null counts and 5 head rows. Use it before guessing column names. It never adds cells and never starts a kernel.",
      inputSchema: z.object({
        name: z
          .string()
          .regex(IDENTIFIER, 'Must be a Python identifier')
          .optional()
          .describe('Variable to describe, e.g. "df". Omit to list all.'),
        ...notebookIdInputs,
      }),
      execute: async ({ name, ...ids }) => {
        const startedAt = Date.now();
        const { notebookId } = deps.ids(ids);
        if (!notebookId) return fail(NO_NOTEBOOK, startedAt, NO_NOTEBOOK);
        try {
          const result = await deps.kernel.inspect(notebookId, name);
          if (!result.kernelRunning) {
            return ok(
              {
                kernelRunning: false,
                message:
                  "The kernel isn't running, so no variables exist yet. Running a cell starts it.",
              },
              startedAt,
            );
          }
          if (result.error) return fail(result.error, startedAt, result.error);
          const data = (result.data ?? {}) as Record<string, unknown>;
          if (typeof data.error === 'string') {
            return fail(data.error, startedAt, data.error);
          }
          return ok({ kernelRunning: true, ...data }, startedAt);
        } catch (error) {
          return fail(error, startedAt, 'Failed to inspect variables');
        }
      },
    }),

    notebooks_packages_list: tool({
      description:
        "List the packages installed in the notebook's Python environment (pip list), as name==version.",
      inputSchema: z.object({ ...notebookIdInputs }),
      execute: async (ids) => {
        const startedAt = Date.now();
        const { notebookId } = deps.ids(ids);
        if (!notebookId) return fail(NO_NOTEBOOK, startedAt, NO_NOTEBOOK);
        try {
          const packages = await deps.env.listPackages(notebookId);
          return ok(
            {
              total: packages.length,
              packages: packages.map((p) => `${p.name}==${p.version}`),
            },
            startedAt,
          );
        } catch (error) {
          return fail(error, startedAt, 'Failed to list packages');
        }
      },
    }),

    notebooks_cell_add: tool({
      description:
        "Add a cell to the notebook without running it. cellType: 'code' (Python), 'sql' (one statement in the connection's dialect; its result becomes a pandas DataFrame named by `variable`, by default df, df_2, …) or 'markdown'. Inserted right after `afterCellId`, or at the end.",
      inputSchema: z.object({
        cellType: z.enum(['code', 'sql', 'markdown']),
        source: z.string().max(100_000),
        afterCellId: z
          .string()
          .optional()
          .describe('Insert after this cell. Omit to append at the end.'),
        variable: z
          .string()
          .regex(IDENTIFIER, 'Must be a Python identifier')
          .optional()
          .describe('SQL cells only: the DataFrame variable for the result'),
        ...notebookIdInputs,
      }),
      execute: async ({ connectionId, notebookId, ...cell }) => {
        const startedAt = Date.now();
        try {
          return ok(
            await deps.request(
              targetOf({ connectionId, notebookId }),
              'cell-add',
              cell,
            ),
            startedAt,
          );
        } catch (error) {
          return fail(error, startedAt, 'Failed to add cell');
        }
      },
    }),

    notebooks_cell_update: tool({
      description:
        "Change a cell's source, type or SQL result variable. Fix a broken cell in place with this instead of adding a copy. Changing the type clears the cell's outputs. Fails while the cell is running or while the user is editing it.",
      inputSchema: z.object({
        cellId: z.string().describe('Cell id from notebooks_get_state'),
        source: z.string().max(100_000).optional(),
        cellType: z.enum(['code', 'sql', 'markdown']).optional(),
        variable: z
          .string()
          .regex(IDENTIFIER, 'Must be a Python identifier')
          .optional()
          .describe('SQL cells only: the DataFrame variable for the result'),
        ...notebookIdInputs,
      }),
      execute: async ({ connectionId, notebookId, ...change }) => {
        const startedAt = Date.now();
        if (
          change.source === undefined &&
          change.cellType === undefined &&
          change.variable === undefined
        ) {
          const message = 'Pass at least one of source, cellType or variable.';
          return fail(message, startedAt, message);
        }
        try {
          return ok(
            await deps.request(
              targetOf({ connectionId, notebookId }),
              'cell-update',
              change,
            ),
            startedAt,
          );
        } catch (error) {
          return fail(error, startedAt, 'Failed to update cell');
        }
      },
    }),

    notebooks_cell_run: tool({
      description:
        "Run a cell in the notebook's kernel and wait up to waitSeconds (default 120) for it to finish. Returns the status and outputs like notebooks_cell_result, with finished: false when the cell is still running. Waits for other running cells to finish before starting. In a new notebook it also waits for the Python environment to be built (that wait counts toward waitSeconds), so don't check and retry yourself. Read-only SQL runs right away; SQL that changes data, shell commands and the first Python run in this chat ask the user first, unless the user allowed them for this chat or switched Autopilot on.",
      inputSchema: z.object({
        cellId: z.string().describe('Cell id from notebooks_get_state'),
        waitSeconds: z
          .number()
          .int()
          .min(1)
          .max(MAX_WAIT_SECONDS)
          .optional()
          .describe(
            `Seconds to wait for the run (1-${MAX_WAIT_SECONDS}, default ${DEFAULT_WAIT_SECONDS})`,
          ),
        ...notebookIdInputs,
      }),
      execute: async ({ cellId, waitSeconds, ...ids }, options) => {
        const startedAt = Date.now();
        // Read now: stopping the chat deletes the agent context before the
        // abort handler below runs.
        const { notebookId } = deps.ids(ids);
        try {
          const target = targetOf(ids);
          const totalWaitMs = (waitSeconds ?? DEFAULT_WAIT_SECONDS) * 1000;
          let cell = await deps.request(target, 'cell-read', { cellId });
          // A new notebook builds its environment first: wait for it, out of
          // the same waitSeconds, and run the cell once it is ready.
          const envWaitStartedAt = Date.now();
          let envWaitedMs = 0;
          while (
            cell.blocked === ENV_CREATING_REASON &&
            Date.now() - envWaitStartedAt < totalWaitMs
          ) {
            // eslint-disable-next-line no-await-in-loop
            const paused = await raceAbort(
              new Promise((resolve) => {
                setTimeout(resolve, ENV_POLL_MS);
              }),
              options?.abortSignal,
            );
            if (paused.aborted) {
              return fail(
                "Stopped. The cell didn't start.",
                startedAt,
                'Stopped.',
              );
            }
            // The time is up: the cell stays blocked, said below.
            if (Date.now() - envWaitStartedAt >= totalWaitMs) break;
            // Stop while the cell is read again must not start it either.
            // eslint-disable-next-line no-await-in-loop
            const reread = await raceAbort(
              deps.request(target, 'cell-read', { cellId }),
              options?.abortSignal,
            );
            if (reread.aborted) {
              return fail(
                "Stopped. The cell didn't start.",
                startedAt,
                'Stopped.',
              );
            }
            cell = reread.value;
            envWaitedMs = Date.now() - envWaitStartedAt;
          }
          const approval = classifyAgentRun(cell);
          if (approval.reason === 'markdown') {
            return ok(
              {
                cellId,
                index: cell.index,
                message: 'Markdown cells have nothing to run.',
              },
              startedAt,
            );
          }
          // Can't run now (env not ready, empty cell, Run all…): say so
          // before asking the user.
          if (cell.blocked) {
            return fail(cell.blocked, startedAt, cell.blocked, {
              blocked: true,
            });
          }
          if (approval.ask !== 'never') {
            const allowed = await deps.confirm({
              toolName: 'notebooks_cell_run',
              command: approvalCommand(cell, approval),
              cwd: `notebook:${cell.notebookName}`,
              // "Allow for this chat": any plain Python in the chat, but
              // shell commands and SQL that changes data only of this
              // notebook, each on its own.
              allowScope:
                approval.ask === 'once-per-chat'
                  ? PYTHON_RUN_ALLOW_SCOPE
                  : `notebook-${approval.reason}:${cell.notebookName}`,
            });
            if (!allowed) {
              return fail(
                'The user denied running this cell.',
                startedAt,
                'The user denied running this cell.',
                { requiresApproval: true },
              );
            }
          }

          // What is left of waitSeconds after waiting for the environment.
          const waitMs = Math.max(1000, totalWaitMs - envWaitedMs);
          // Start only when the kernel has nothing queued: a queued request
          // can't be cancelled, so a cell started behind others would still
          // run after Stop. Started on an empty queue, it runs first and the
          // abort below can interrupt it.
          let runWaitMs = waitMs;
          if (notebookId) {
            const queueEmpty = () =>
              deps.kernel.getStatus(notebookId).queue.length === 0;
            if (!queueEmpty()) {
              const waitStartedAt = Date.now();
              const queued = await waitForEmptyQueue(
                queueEmpty,
                waitMs,
                options?.abortSignal,
              );
              if (queued === 'aborted') {
                return fail(
                  "Stopped. The cell didn't start.",
                  startedAt,
                  'Stopped.',
                );
              }
              if (queued === 'timeout') {
                return fail(
                  QUEUE_TIMEOUT_MESSAGE,
                  startedAt,
                  QUEUE_TIMEOUT_MESSAGE,
                  {
                    started: false,
                  },
                );
              }
              runWaitMs = Math.max(1000, waitMs - (Date.now() - waitStartedAt));
            }
          }
          // Stopped on the way here: the cell is not started at all.
          if (options?.abortSignal?.aborted) {
            return fail(
              "Stopped. The cell didn't start.",
              startedAt,
              'Stopped.',
            );
          }

          const run = deps.request(
            target,
            'cell-run',
            {
              cellId,
              expectedSource: cell.source,
              expectedType: cell.type,
              waitMs: runWaitMs,
            },
            runWaitMs + BRIDGE_GRACE_MS,
          );
          const outcome = await raceAbort(run, options?.abortSignal);
          if (outcome.aborted) {
            run.catch(() => undefined);
            if (
              notebookId &&
              deps.kernel.getStatus(notebookId).queue[0] === cellId
            ) {
              await deps.kernel.interrupt(notebookId).catch(() => undefined);
              return fail(
                'Stopped. The cell was interrupted.',
                startedAt,
                'Stopped.',
              );
            }
            return fail('Stopped waiting for the cell.', startedAt, 'Stopped.');
          }

          const result = outcome.value;
          if (result.blocked) {
            return fail(result.blocked, startedAt, result.blocked, {
              blocked: true,
            });
          }
          return ok(
            result.finished
              ? result
              : {
                  ...result,
                  note: 'The cell is still running. Check it later with notebooks_cell_result.',
                },
            startedAt,
            RESULT_MAX_OUTPUT_TOKENS,
          );
        } catch (error) {
          return fail(error, startedAt, 'Failed to run cell');
        }
      },
    }),

    notebooks_packages_install: tool({
      description:
        "pip install packages into the notebook's Python environment. Asks the user first, unless they allowed installs for this chat or switched Autopilot on. Takes pip specs such as 'pandas' or 'plotly>=5'. New packages import without a kernel restart; upgrading an already imported package needs a restart, which only the user can do.",
      inputSchema: z.object({
        packages: z
          .array(z.string().min(1).max(200))
          .min(1)
          .max(20)
          .describe('pip requirement specs, e.g. ["pandas", "plotly>=5"]'),
        ...notebookIdInputs,
      }),
      execute: async ({ packages, ...ids }) => {
        const startedAt = Date.now();
        const { notebookId } = deps.ids(ids);
        if (!notebookId) return fail(NO_NOTEBOOK, startedAt, NO_NOTEBOOK);
        try {
          const allowed = await deps.confirm({
            toolName: 'notebooks_packages_install',
            command: `pip install ${packages.join(' ')}`,
            cwd: `notebook env: ${await notebookName(ids)}`,
          });
          if (!allowed) {
            return fail(
              'The user denied installing these packages.',
              startedAt,
              'The user denied installing these packages.',
              { requiresApproval: true },
            );
          }
          const log = await deps.env.installPackages(notebookId, packages);
          return ok(
            {
              installed: packages,
              logTail: log.slice(-INSTALL_LOG_TAIL_CHARS),
            },
            startedAt,
          );
        } catch (error) {
          return fail(error, startedAt, 'Failed to install packages');
        }
      },
    }),
  };
}
