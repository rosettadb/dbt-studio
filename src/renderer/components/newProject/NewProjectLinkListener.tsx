import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { newProjectSources } from '../../../extensionHost/renderer/contributions.renderer';
import {
  subscribeToNewProjectLinks,
  takeNewProjectLink,
} from '../../services/projects.service';
import type { NewProjectStart } from '.';

/**
 * Opens the New Project wizard on its Details step when a website sends the
 * user to Studio with something to start from ("Open in Studio" on the Hub).
 */
export const NewProjectLinkListener: React.FC = () => {
  const navigate = useNavigate();
  // The window of the first setup has no projects yet: the link waits.
  const isSetup = useLocation().pathname.startsWith('/setup');

  React.useEffect(() => {
    if (isSetup) return undefined;
    let newestLink: unknown;
    const openWizard = async () => {
      const link = await takeNewProjectLink();
      if (!link) return;
      newestLink = link;
      const source = newProjectSources.get(link.sourceId);
      if (!source) {
        toast.error(
          `Studio can't open this link: the extension "${link.sourceId}" is missing or switched off.`,
        );
        return;
      }
      try {
        const selected = await source.load(link.itemId);
        // Another one was clicked while this one loaded.
        if (newestLink !== link) return;
        const startFrom: NewProjectStart = { sourceId: source.id, selected };
        navigate('/app/select-project', { state: { startFrom } });
      } catch (error) {
        toast.error(error instanceof Error ? error.message : String(error));
      }
    };

    // One may have started Studio; others come while it is open.
    openWizard();
    return subscribeToNewProjectLinks(openWizard);
  }, [isSetup]);

  return null;
};
