import React from 'react';
import { AppContextType } from '../../types/frontend';
import { Splash } from '../components';
import {
  useGetProjects,
  useGetSelectedProject,
  useGetSettings,
  useRefreshOnProjectsChanged,
  useProfile,
} from '../controllers';
import { useGetActiveAIProvider } from '../controllers/aiProviders.controller';
import { Project, Table } from '../../types/backend';
import { projectsServices } from '../services';
import useLocalStorage from '../hooks/useLocalStorage';

type Props = {
  children: React.ReactNode;
};

export const AppContext = React.createContext<AppContextType>({
  projects: [],
  selectedProject: {} as Project,
  isSidebarOpen: true,
  setIsSidebarOpen: () => {},
  sidebarContent: <div />,
  setSidebarContent: () => {},
  fetchSchema: async () => {},
  schema: [],
  isAiProviderSet: false,
  isChatOpen: false,
  setIsChatOpen: () => {},
  pendingMessage: null,
  setPendingMessage: () => {},
  openChatWithMessage: () => {},
  env: 'local',
});

/** Where the choice of the AI workspace layout is kept. */
export const AI_WORKSPACE_STORAGE_KEY = 'studio.aiWorkspace';

const AppProvider: React.FC<Props> = ({ children }) => {
  const { data: projects = [] } = useGetProjects();
  const { data: settings } = useGetSettings();
  const { data: selectedProject, isLoading } = useGetSelectedProject();
  // The assistant can create and select projects from the main process.
  useRefreshOnProjectsChanged();
  const { data: activeAIProvider } = useGetActiveAIProvider();
  const { data: profile } = useProfile();

  const [isSidebarOpen, setIsSidebarOpen] = React.useState(true);
  const [isChatOpen, setIsChatOpen] = React.useState(false);
  const [isAiWorkspace, setIsAiWorkspace] = useLocalStorage<boolean>(
    AI_WORKSPACE_STORAGE_KEY,
    'false',
  );
  const [isLoadingSchema, setIsLoadingSchema] = React.useState(false);
  const [schema, setSchema] = React.useState<Table[]>();
  const [lastFetchedProjectId, setLastFetchedProjectId] = React.useState<
    string | null
  >(null);
  const [sidebarContent, setSidebarContent] = React.useState<React.ReactNode>(
    <div />,
  );

  const [pendingMessage, setPendingMessage] = React.useState<string | null>(
    null,
  );

  const isAiProviderSet = !!activeAIProvider;

  const openChatWithMessage = React.useCallback((message: string) => {
    setPendingMessage(message);
    setIsChatOpen(true);
  }, []);

  const fetchSchema = React.useCallback(
    async (forceRefresh = false) => {
      if (selectedProject?.connectionId) {
        // Skip fetch if we already have schema for this project and it's not a forced refresh
        if (
          !forceRefresh &&
          lastFetchedProjectId === selectedProject.id &&
          schema &&
          schema.length > 0
        ) {
          return;
        }

        setIsLoadingSchema(true);
        try {
          // Only clear schema on forced refresh to avoid flickering
          if (forceRefresh) {
            setSchema([]);
          }

          const schemaRes =
            await projectsServices.extractSchema(selectedProject);
          setSchema(schemaRes);
          setLastFetchedProjectId(selectedProject.id);
        } catch (error) {
          // Clear schema on error to ensure no stale data is shown
          setSchema([]);
          setLastFetchedProjectId(null);
          // eslint-disable-next-line no-console
          console.error('Failed to fetch schema:', error);
        } finally {
          setIsLoadingSchema(false);
        }
      } else {
        // Clear schema when there is no project, or it has no connection
        setSchema([]);
        setLastFetchedProjectId(null);
      }
    },
    [selectedProject, lastFetchedProjectId],
  );

  React.useEffect(() => {
    // Only fetch if we don't have schema for the current project
    if (
      selectedProject &&
      (!schema || lastFetchedProjectId !== selectedProject.id)
    ) {
      fetchSchema();
    }
  }, [selectedProject?.id]);

  // Memoize the fetchSchema function that forces refresh for manual calls
  const manualFetchSchema = React.useCallback(
    () => fetchSchema(true),
    [fetchSchema],
  );

  const value: AppContextType = React.useMemo(() => {
    return {
      projects: projects.sort(
        (a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0),
      ),
      selectedProject: selectedProject!,
      sidebarContent,
      setSidebarContent,
      schema,
      fetchSchema: manualFetchSchema,
      isSidebarOpen,
      setIsSidebarOpen,
      isLoadingSchema,
      isAiProviderSet,
      isChatOpen,
      setIsChatOpen,
      isAiWorkspace: isAiWorkspace === true,
      setIsAiWorkspace,
      // Add new properties
      pendingMessage,
      setPendingMessage,
      openChatWithMessage,
      authenticatedUser: profile,
      env: profile ? (settings?.env ?? 'local') : 'local',
    };
  }, [
    projects,
    sidebarContent,
    schema,
    isLoadingSchema,
    isSidebarOpen,
    selectedProject,
    isAiProviderSet,
    isChatOpen,
    isAiWorkspace,
    setIsAiWorkspace,
    manualFetchSchema,
    pendingMessage,
    openChatWithMessage,
    profile,
    settings,
  ]);

  if (isLoading) {
    return <Splash loaderMessage="Loading project..." />;
  }

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export { AppProvider };
