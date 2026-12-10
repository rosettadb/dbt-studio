import React from 'react';
import { toast } from 'react-toastify';
import type { ProjectMenuItem } from '../../../../extensionApi/renderer';
import { icons } from '../../../../extensionApi/studio/icons';
import { projectTypeOf } from '../../../../extensionApi/studio/projectTypes';
import { layerStore, type RosettaLayer } from './layerStore';

const RosettaIcon: React.FC = () => (
  <img
    src={icons.rosetta}
    alt="Rosetta"
    width={18}
    height={18}
    style={{
      display: 'inline-block',
      objectFit: 'contain',
    }}
  />
);

// True while a layer is being generated: the Run button shows progress
// meanwhile.
const useIsGeneratingLayer = (): boolean =>
  React.useSyncExternalStore(
    layerStore.subscribe,
    () => layerStore.getState().isRunning,
  );

const layerItem = (
  layer: RosettaLayer,
  order: number,
  name: string,
  subTitle: string,
): ProjectMenuItem => ({
  id: `rosetta.layer.${layer}`,
  // Below 0: before the dbt commands (0) in the dropdown.
  order,
  name,
  subTitle,
  icon: RosettaIcon,
  // The CLI runs on this machine.
  localOnly: true,
  // Only in projects with dbt, like the dialogs (RosettaLayerOverlays):
  // Rosetta generates dbt models.
  when: (project) => projectTypeOf(project).capabilities.dbt,
  onSelect: ({ settings }) => {
    if (!settings?.rosettaPath) {
      toast.info('Please configure RosettaDB path in settings');
      return;
    }
    layerStore.open(layer);
  },
  useIsBusy: useIsGeneratingLayer,
  command: {
    id: `rosetta.layer.${name.toLowerCase().replace(/[^a-z]+/g, '-')}`,
    label: `Rosetta: Generate ${name}`,
  },
});

/**
 * The Rosetta layers at the top of the dropdown of the project's Run
 * button: each opens its dialog, which runs `rosetta dbt-next` into the
 * project's models.
 */
export const rosettaLayerMenuItems: ProjectMenuItem[] = [
  layerItem('raw', -300, 'Raw Layer', 'Generate dbt Raw Layer'),
  layerItem(
    'staging',
    -200,
    'Staging Layer',
    'Generate dbt Staging Layer (runs extract first)',
  ),
  layerItem(
    'incremental',
    -100,
    'Incremental/Enhanced Layer',
    'Generate dbt Incremental Layer',
  ),
];
