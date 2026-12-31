import type {
  ExtensionRendererApi,
  ExtensionRendererModule,
} from '../../../extensionApi/renderer';
import type { Disposable } from '../../../extensionApi/shared';
import {
  TRANSFER_CHANNELS,
  type TransferLogEvent,
  type TransferRunEvent,
} from '../shared/transferTypes';
import TransferScreen from './TransferScreen';
import {
  TRANSFER_NEW_COMMAND_ID,
  TRANSFER_SCREEN_PATH,
  transferDashboardCard,
  transferNavigationItem,
} from './contributions';
import { ipc } from './ipc';
import { getAvailability, messageOf } from './transfer.service';
import { transferStore } from './transferStore';

/**
 * UI half of the Transfer extension.
 *
 * The screen, its sidebar entry and its Home card are there only while the
 * installed Rosetta CLI says it can transfer (3.0.0 and later): they are
 * added when it does and taken out again when it does not. With an older
 * CLI, or none, nothing of this extension shows.
 */
const activate = (api: ExtensionRendererApi): void => {
  ipc.bind(api.ipc);

  // A transfer goes on while the user is on another screen: the store hears
  // about it from here, not from the screen.
  ipc.on(TRANSFER_CHANNELS.runUpdated, (event: TransferRunEvent) =>
    transferStore.applyRun(event.run),
  );
  ipc.on(TRANSFER_CHANNELS.logAppended, (event: TransferLogEvent) =>
    transferStore.appendLog(event.runId, event.lines),
  );

  let shown: Disposable[] = [];
  const show = () => {
    if (shown.length > 0) return;
    shown = [
      api.navigation.addItem(transferNavigationItem),
      api.screens.add({
        id: 'transfer',
        paths: ['transfer'],
        Component: TransferScreen,
      }),
      api.dashboard.addCard(transferDashboardCard),
      api.commands.add({
        id: TRANSFER_NEW_COMMAND_ID,
        label: 'Transfer: New transfer',
        run: () => {
          transferStore.select(null);
          window.location.hash = `#${TRANSFER_SCREEN_PATH}`;
        },
      }),
    ];
  };
  const hide = () => {
    shown.forEach((contribution) => contribution.dispose());
    shown = [];
  };

  // The latest answer counts: an install and an uninstall can follow each other closely.
  let asked = 0;
  const refresh = async () => {
    asked += 1;
    const question = asked;
    try {
      const availability = await getAvailability();
      if (question !== asked) return;
      transferStore.setAvailability(availability);
      if (availability.available) {
        show();
      } else {
        api.log.info(`Transfer is not shown: ${availability.reason}`);
        hide();
      }
    } catch (error) {
      if (question !== asked) return;
      api.log.warn(`Transfer is not shown: ${messageOf(error)}`);
      hide();
    }
  };

  refresh();
  // A CLI version was installed or removed.
  ipc.on(TRANSFER_CHANNELS.availabilityChanged, () => {
    refresh();
  });

  api.subscriptions.push({ dispose: hide });
};

const deactivate = (): void => {
  transferStore.reset();
};

export const transferRenderer: ExtensionRendererModule = {
  activate,
  deactivate,
};
