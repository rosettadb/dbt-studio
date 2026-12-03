import { registerTerminalPanel } from './registry';
import { terminalPanel } from './TerminalPanel';
import { shellPanel } from './ShellPanel';
import { processPanel } from './ProcessPanel';
import { queryResultsPanel } from './QueryResultsPanel';
import { cloudLogsPanel } from './CloudLogsPanel';

// `order` is tab order. Adding a bottom panel = one module exporting a
// TerminalPanelDefinition + one line here. Extensions add theirs themselves:
// the Lineage (300) and Run History (600) panels of the dbt extension, the
// runner logs panel of the Pipelines extension (800), the board server panel
// of dbt Charts (900).
registerTerminalPanel({ ...terminalPanel, order: 100 });
registerTerminalPanel({ ...shellPanel, order: 200 });
registerTerminalPanel({ ...processPanel, order: 400 });
registerTerminalPanel({ ...queryResultsPanel, order: 500 });
registerTerminalPanel({ ...cloudLogsPanel, order: 700 });

export {
  terminalPanelRegistry,
  registerTerminalPanel,
  listTerminalPanels,
  DEFAULT_TERMINAL_PANEL_ID,
} from './registry';
export type {
  TerminalPanelDefinition,
  TerminalPanelContext,
  TerminalPanelState,
} from './types';
