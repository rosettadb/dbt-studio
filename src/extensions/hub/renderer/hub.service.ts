import type { Project } from '../../../extensionApi/studio/types';
import type { CreateHubProjectRequest, HubProduct } from '../shared/hubTypes';
import { ipc } from './ipc';

// IPC errors arrive as "Error invoking remote method 'x': Error: message".
const invoke = async (channel: string, body?: unknown) => {
  try {
    return await ipc.invoke(channel, body);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      message.replace(
        /^Error invoking remote method '[^']+': (?:\w*Error: )?/,
        '',
      ),
    );
  }
};

export const getHubProduct = (id: string): Promise<HubProduct> =>
  invoke('hub:product', id);

export const createProjectFromHub = (
  request: CreateHubProjectRequest,
): Promise<Project> => invoke('hub:create-project', request);
