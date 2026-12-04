import React from 'react';
import { AccountTreeOutlined } from '@mui/icons-material';
import type {
  SetupChoiceProps,
  SetupItem,
} from '../../../extensionApi/renderer';
import { settingsServices } from '../../services';
import { flowfileInstall } from '../../services/flowfile.service';
import { FlowfileChoice } from './index';

type FlowfileSetupState = { includeFlowfile: boolean };

const ToolsChoice: React.FC<SetupChoiceProps<FlowfileSetupState>> = ({
  state,
  setState,
}) => (
  <FlowfileChoice
    includeFlowfile={state.includeFlowfile}
    setIncludeFlowfile={(includeFlowfile) =>
      setState((previous) => ({ ...previous, includeFlowfile }))
    }
  />
);

/** Studio's own setup item: the optional tools (Flowfile), asked last. */
export const flowfileSetupItem: SetupItem<FlowfileSetupState> = {
  id: 'flowfile',
  order: 500,
  initialState: { includeFlowfile: false },
  choices: [
    {
      id: 'tools',
      title: () => 'Optional tools',
      doneTitle: 'Optional tools',
      summary: (state) => (state.includeFlowfile ? 'Flowfile' : 'None'),
      Component: ToolsChoice,
      continueButton: true,
    },
  ],
  install: (state) =>
    state.includeFlowfile
      ? {
          label: 'Flowfile',
          icon: <AccountTreeOutlined fontSize="small" />,
          run: async () => {
            const result = await flowfileInstall();
            if (!result.ok) {
              throw new Error(result.error || 'Flowfile installation failed.');
            }
            const settings = await settingsServices.getSettings();
            return { version: settings.flowfileVersion };
          },
        }
      : null,
};
