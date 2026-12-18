import React from 'react';

export type AppLayoutSlots = {
  sidebarContent?: React.ReactNode;
  panelHeaderLeft?: React.ReactNode;
  panelTitle?: string;
  topMenuActions?: React.ReactNode;
};

type ContextValue = {
  setSlots: (slots: AppLayoutSlots) => void;
  /**
   * Opens the AI workspace over the screen that is shown (or goes back to
   * its conversation from its settings or plugins), without its route.
   */
  openAiWorkspace?: () => void;
};

export const AppLayoutContext = React.createContext<ContextValue | null>(null);

export const useAppLayoutContext = () => React.useContext(AppLayoutContext);
