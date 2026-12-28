import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Alert,
  Button,
  TextField,
  Box,
  InputAdornment,
  IconButton,
  Menu,
  MenuItem,
  ListItemIcon,
  ListItemText,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Tooltip,
  Chip,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import SearchIcon from '@mui/icons-material/Search';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import DeleteIcon from '@mui/icons-material/Delete';
import PlaylistRemoveIcon from '@mui/icons-material/PlaylistRemove';
import SearchOffIcon from '@mui/icons-material/SearchOff';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';
import DriveFolderUploadIcon from '@mui/icons-material/DriveFolderUpload';
import DatabaseIcon from '@mui/icons-material/Storage';
import RocketLaunchIcon from '@mui/icons-material/RocketLaunch';
import { toast } from 'react-toastify';
import { Cable } from '@mui/icons-material';
import moment from 'moment';
import { connectionIcon } from '../../../connections/registry.renderer';
import { projectsServices, connectorsServices } from '../../services';
import {
  useDeleteProject,
  useRemoveProjectFromList,
  useFilePicker,
  useGetConnections,
  useGetProjects,
  useGetSettings,
  useSelectProject,
  useUpdateProject,
  useDuckLakeInstances,
} from '../../controllers';
import {
  AddConnectionModal,
  CloneRepoModal,
  Icon,
  GetStartedModal,
  NewProject,
} from '../../components';
import { ViewToggle } from '../../components/cloudExplorer/ViewToggle';
import { DatabaseCylinderIcon } from '../../components/icon/DatabaseCylinderIcon';
import { icons } from '../../../../assets';
import { AppLayout } from '../../layouts';
import { Project } from '../../../types/backend';
import type { NewProjectStart } from '../../components/newProject';
import { newProjectSources } from '../../../extensionHost/renderer/contributions.renderer';
import type { NewProjectDetails } from '../../../extensionApi/renderer';
import {
  defaultNewProjectType,
  defaultTemplateItems,
  projectTypeOf,
} from '../../../shared/projectTypes';
import type { ProjectType } from '../../../types/projectTypes';
import { projectTypeUiOf } from '../../components/projectTypes';
import {
  duckLakeInstanceConnectionId,
  duckLakeInstanceIdOf,
} from '../../../shared/duckLakeInstanceIds';
import {
  ConnectionIcon,
  EmptyStateContainer,
  EmptyStateDescription,
  EmptyStateIcon,
  EmptyStateTitle,
  HeaderContainer,
  ProjectActions,
  ProjectCard,
  ProjectCardContent,
  ProjectDetailLine,
  ProjectGridCard,
  ProjectGridCardHeader,
  ProjectInfo,
  ProjectMuiIcon,
  ProjectPath,
  ProjectsCardGrid,
  ProjectsContainer,
  ProjectSelectionContainer,
  ProjectsStickyHeader,
  ProjectTitle,
  SearchContainer,
  TaglineContainer,
  TaglineText,
} from './styles';
import ProjectGitDetails from './ProjectGitDetails';
import { path } from '../../lib/path';

const PROJECTS_VIEW_STORAGE_KEY = 'selectProject.view';

const SelectProject: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  // How this screen was entered. `afterOpen` is set by whoever needs a
  // project first (the Home Pipeline card): the project picked or created
  // here opens and then runs that command, and `message` is shown as a
  // banner meanwhile. `startNewProject` opens the new project form.
  const [entryState] = React.useState(() => {
    const state = location.state as {
      afterOpen?: { command?: unknown; message?: unknown };
      startNewProject?: boolean;
    } | null;
    const command = state?.afterOpen?.command;
    const message = state?.afterOpen?.message;
    return {
      afterOpen:
        typeof command === 'string'
          ? {
              command,
              message: typeof message === 'string' ? message : undefined,
            }
          : undefined,
      startNewProject: state?.startNewProject === true,
    };
  });
  const { afterOpen } = entryState;
  const projectScreenState = afterOpen
    ? { runCommand: afterOpen.command }
    : undefined;

  // Clear the nav state so a back-navigation doesn't re-enter that mode
  // or reopen the new project form
  React.useEffect(() => {
    if (afterOpen || entryState.startNewProject) {
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, []);

  const { mutateAsync: selectProject } = useSelectProject();
  const { data: settings } = useGetSettings();
  const { data: projects = [], refetch: refetchProjects } = useGetProjects();
  const { data: connections = [], isLoading: isLoadingConnections } =
    useGetConnections();
  const { data: datalakeInstances = [], isLoading: isLoadingDatalakes } =
    useDuckLakeInstances();
  const [selectedConnection, setSelectedConnection] =
    React.useState<string>('');
  const [isCloneModalOpen, setIsCloneModalOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [projectsView, setProjectsView] = React.useState<'list' | 'card'>(
    () => {
      try {
        return localStorage.getItem(PROJECTS_VIEW_STORAGE_KEY) === 'card'
          ? 'card'
          : 'list';
      } catch {
        return 'list';
      }
    },
  );
  const [isAddingProject, setIsAddingProject] = React.useState(
    entryState.startNewProject,
  );
  const [newProject, setNewProject] = React.useState({
    name: '',
    createTemplateFolders: true,
  });
  const [newProjectType, setNewProjectType] = React.useState<ProjectType>(
    defaultNewProjectType,
  );
  const [newProjectInclude, setNewProjectInclude] = React.useState<string[]>(
    () => defaultTemplateItems(defaultNewProjectType()),
  );
  const [connectionType, setConnectionType] = React.useState<
    'standard' | 'datalake'
  >('standard');
  // What the wizard starts from when a link opened it (NewProjectLinkListener).
  // `key` makes a new wizard for every link, also while one is open.
  const [startFrom, setStartFrom] = React.useState<
    (NewProjectStart & { key: string }) | null
  >(null);
  const newestLinkKey = React.useRef<string>();
  const { mutate: getFiles } = useFilePicker();

  React.useEffect(() => {
    const start = (location.state as { startFrom?: NewProjectStart } | null)
      ?.startFrom;
    const source = start && newProjectSources.get(start.sourceId);
    if (!source) return;
    const type = source.projectType(start.selected);
    setNewProjectType(type);
    // For Back, which leads to the blank project types.
    setNewProjectInclude(defaultTemplateItems(type));
    setSelectedConnection('');
    setConnectionType('standard');
    setStartFrom({ ...start, key: location.key });
    newestLinkKey.current = location.key;
    setIsAddingProject(true);
    navigate(location.pathname, { replace: true, state: {} });
  }, [location.state]);

  const [defaultProjectPath, setDefaultProjectPath] = React.useState<string>(
    settings?.projectsDirectory ?? '',
  );
  const [menuAnchorEl, setMenuAnchorEl] = React.useState<HTMLElement | null>(
    null,
  );
  const [activeProjectId, setActiveProjectId] = React.useState<
    number | string | null
  >(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = React.useState(false);
  const [projectToDelete, setProjectToDelete] = React.useState<{
    id: string;
    name: string;
  } | null>(null);
  const [removeFromListDialogOpen, setRemoveFromListDialogOpen] =
    React.useState(false);
  const [projectToRemoveFromList, setProjectToRemoveFromList] = React.useState<{
    id: string;
    name: string;
  } | null>(null);
  const [isGetStartedModalOpen, setIsGetStartedModalOpen] =
    React.useState(false);
  const [isAddConnectionModalOpen, setIsAddConnectionModalOpen] =
    React.useState(false);
  const [selectedProjectForConnection, setSelectedProjectForConnection] =
    React.useState<Project | null>(null);

  const { mutate: deleteProject } = useDeleteProject({
    onSuccess: () => {
      toast.info(`Project ${projectToDelete?.name} successfully deleted!`);
    },
  });

  const { mutate: removeProjectFromList } = useRemoveProjectFromList({
    onSuccess: () => {
      toast.info(
        `Project ${projectToRemoveFromList?.name} removed from Studio.`,
      );
    },
  });

  const { mutate: updateProject } = useUpdateProject();

  // The project's type (dbt, Analytics) starts the title; its name shows on
  // hover. The connection's own logo is on the connection chip instead.
  const renderProjectIcon = (project: Project) => {
    const { Icon: TypeIcon } = projectTypeUiOf(project);
    return (
      <Tooltip title={projectTypeOf(project).title}>
        <ProjectMuiIcon data-testid={`project-type-icon-${project.name}`}>
          <TypeIcon size={22} />
        </ProjectMuiIcon>
      </Tooltip>
    );
  };

  // The connection's logo (DuckDB, Postgres...) on its chip; the database
  // cylinder when the type has no logo or there is no connection
  const renderConnectionChipIcon = (connType?: string) => {
    const src = connType ? connectionIcon(connType) : undefined;
    if (src) {
      return (
        <Box
          component="img"
          src={src}
          alt={connType}
          data-testid="connection-chip-logo"
          sx={{ width: 16, height: 16, mr: 0.75, objectFit: 'contain' }}
        />
      );
    }
    return <DatabaseCylinderIcon sx={{ fontSize: 16, mr: 0.75 }} />;
  };

  const renderConnectionIcon = (connType: string) => {
    const iconSrc = connectionIcon(connType);
    if (iconSrc) {
      return <ConnectionIcon src={iconSrc} alt={connType} />;
    }
    return <DatabaseIcon sx={{ fontSize: 20, marginRight: 0.75 }} />;
  };

  const handleOpenMenu = (
    event: React.MouseEvent<HTMLElement>,
    projectId: string,
  ) => {
    event.stopPropagation();
    setMenuAnchorEl(event.currentTarget);
    setActiveProjectId(projectId);
  };

  const handleCloseMenu = () => {
    setMenuAnchorEl(null);
    setActiveProjectId(null);
  };

  const handleDeleteProject = () => {
    const projectToRemove = projects.find((p) => p.id === activeProjectId);
    if (projectToRemove) {
      setProjectToDelete({
        id: projectToRemove.id,
        name: projectToRemove.name,
      });
      setDeleteDialogOpen(true);
    }
    handleCloseMenu();
  };

  const confirmDeleteProject = async () => {
    if (projectToDelete) {
      deleteProject({ id: projectToDelete.id });
    }
    setDeleteDialogOpen(false);
    setProjectToDelete(null);
  };

  const handleRemoveProjectFromList = () => {
    const project = projects.find((p) => p.id === activeProjectId);
    if (project) {
      setProjectToRemoveFromList({ id: project.id, name: project.name });
      setRemoveFromListDialogOpen(true);
    }
    handleCloseMenu();
  };

  const confirmRemoveProjectFromList = async () => {
    if (projectToRemoveFromList) {
      removeProjectFromList({ id: projectToRemoveFromList.id });
    }
    setRemoveFromListDialogOpen(false);
    setProjectToRemoveFromList(null);
  };

  const validateProjectName = (
    name: string,
  ): { isValid: boolean; message?: string } => {
    if (!name.trim()) {
      return { isValid: false, message: 'Project name cannot be empty' };
    }

    if (name.length < 3) {
      return {
        isValid: false,
        message: 'Project name must be at least 3 characters',
      };
    }

    if (!/^[a-zA-Z]\w*$/.test(name)) {
      return {
        isValid: false,
        message:
          'Project name must start with a letter and only contain letters, numbers, and underscores (no spaces, hyphens or special characters)',
      };
    }

    const projectExists = projects.some(
      (p) => p.name.toLowerCase() === name.toLowerCase(),
    );

    if (projectExists) {
      return {
        isValid: false,
        message: 'A project with this name already exists',
      };
    }

    return { isValid: true };
  };

  // `createFromSource` creates the project in place of a blank one, when it
  // starts from something an extension added to the wizard.
  const handleAddProject = async (
    createFromSource?: (details: NewProjectDetails) => Promise<Project>,
  ) => {
    const validation = validateProjectName(newProject.name);

    if (!validation.isValid) {
      toast.error(validation.message);
      return;
    }

    const linkKey = newestLinkKey.current;
    try {
      const projectPath = path.join(defaultProjectPath, newProject.name);

      let connectionId = selectedConnection || undefined;

      if (connectionType === 'datalake' && selectedConnection) {
        const datalakeInstance = datalakeInstances.find(
          (dl) => dl.id === selectedConnection,
        );

        if (
          datalakeInstance &&
          projectTypeOf({ type: newProjectType }).capabilities
            .datalakeAsInstance
        ) {
          // Linked to the instance itself, as the SQL Editor and Notebooks
          // query it; no saved DuckLake connection (that's for dbt)
          connectionId = duckLakeInstanceConnectionId(datalakeInstance.id);
        } else if (datalakeInstance) {
          const sanitizedName =
            `${datalakeInstance.name}_${newProject.name}`.replace(
              /[^a-zA-Z0-9_]/g,
              '_',
            );
          const datalakeConnection = {
            type: 'ducklake' as const,
            name: sanitizedName,
            host: '',
            port: 0,
            instanceId: datalakeInstance.id,
            dataPath: datalakeInstance.dataPath,
            status: datalakeInstance.status,
          };
          connectionId =
            await connectorsServices.saveConnection(datalakeConnection);
        } else {
          // Datalake instance not found - don't use the raw instance ID
          connectionId = undefined;
        }
      }
      const project = createFromSource
        ? await createFromSource({
            projectPath,
            name: newProject.name,
            connectionId,
          })
        : await projectsServices.addProject({
            name: projectPath,
            connectionId,
            createTemplateFolders: newProjectInclude.length > 0,
            type: newProjectType,
            include: newProjectInclude,
          });

      // A link opened a new wizard meanwhile: leave that one alone.
      if (newestLinkKey.current !== linkKey) {
        toast.success(`Project ${project.name} created successfully!`);
        refetchProjects();
        return;
      }

      await selectProject({ projectId: project.id });

      toast.success(`Project ${project.name} created successfully!`);
      setIsAddingProject(false);
      setNewProject({ name: '', createTemplateFolders: true });
      setNewProjectType(defaultNewProjectType());
      setNewProjectInclude(defaultTemplateItems(defaultNewProjectType()));
      setSelectedConnection('');
      setConnectionType('standard');
      navigate('/app/dbt-project', { state: projectScreenState });
    } catch (error) {
      toast.error(
        `Failed to create project: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  };

  const handleGetStarted = () => {
    setIsGetStartedModalOpen(true);
  };

  const handleAddConnection = (project: Project) => {
    setSelectedProjectForConnection(project);
    setIsAddConnectionModalOpen(true);
  };

  const handleConnectionModalClose = () => {
    setIsAddConnectionModalOpen(false);
    setSelectedProjectForConnection(null);
  };

  const handleRemoveConnection = (project: Project) => {
    updateProject({
      ...project,
      connectionId: undefined,
    });
    toast.success(
      `Connection removed from project ${project.name} successfully!`,
    );
  };

  const filteredProjects = projects.filter((project) =>
    project.name.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  const handleProjectsViewChange = (view: 'list' | 'card') => {
    setProjectsView(view);
    try {
      localStorage.setItem(PROJECTS_VIEW_STORAGE_KEY, view);
    } catch {
      // The view still switches; it just won't be remembered next time
    }
  };

  const handleImportProject = async () => {
    try {
      const project = await projectsServices.addProjectFromFolder();
      if (project && project.id) {
        await selectProject({
          projectId: project.id,
        });
        setIsAddingProject(false);
        setNewProject({
          name: '',
          createTemplateFolders: true,
        });

        // Show different success messages based on whether it was extracted
        if (project.isExtracted) {
          toast.success(
            `Project ${project.name} imported from compressed file successfully!`,
          );
        } else {
          toast.success(`Project ${project.name} loaded successfully!`);
        }

        navigate('/app/dbt-project', {
          state: projectScreenState,
        });
      } else {
        toast.error('Failed to import project.');
      }
    } catch (error: any) {
      if (
        error instanceof Error &&
        error.message === 'No file or folder selected'
      ) {
        return;
      }

      // Show more specific error messages
      if (error.message.includes('compressed')) {
        toast.error(
          'Failed to extract compressed file. Please ensure it contains a valid dbt project.',
        );
      } else if (error.message.includes('validation')) {
        toast.error(
          'Invalid dbt project structure. Please ensure the folder contains a valid dbt_project.yml file.',
        );
      } else if (
        error.message.includes('already exists') ||
        error.message.includes('already imported')
      ) {
        toast.error(error.message);
      } else {
        toast.error('Failed to import project. Please try again.');
      }
    }
  };

  const handleOpenProject = async (project: Project) => {
    await selectProject({ projectId: project.id });
    navigate('/app/dbt-project', { state: projectScreenState });
  };

  const getProjectDatesLine = (project: Project) =>
    [
      `Added ${moment(project.createdAt).format('MMM D, YYYY')}`,
      project.lastOpenedAt &&
        `Last active ${moment(project.lastOpenedAt).fromNow()}`,
    ]
      .filter(Boolean)
      .join(' · ');

  // The project's connection: a saved connection, or for an Analytics
  // project possibly a DuckLake instance linked directly (`ducklake-<id>`)
  const linkedConnectionOf = (
    project?: Project,
  ): { name: string; type: string } | undefined => {
    if (!project) return undefined;
    if (project.connection?.name) {
      return { name: project.connection.name, type: project.connection.type };
    }
    const instanceId = duckLakeInstanceIdOf(project.connectionId);
    const instance = instanceId
      ? datalakeInstances.find((i) => i.id === instanceId)
      : undefined;
    return instance ? { name: instance.name, type: 'ducklake' } : undefined;
  };

  const renderConnectionChip = (project: Project) => {
    const linked = linkedConnectionOf(project);
    // Only show badge if connection name exists
    if (linked) {
      return (
        <Chip
          label={
            <Box sx={{ display: 'flex', alignItems: 'center' }}>
              {renderConnectionChipIcon(linked.type)}
              {linked.name}
            </Box>
          }
          size="small"
          sx={{
            mr: 1,
            fontWeight: 500,
            fontSize: 12,
            textTransform: 'none',
            bgcolor: 'background.paper',
            color: 'primary.main',
            border: '1px solid',
            borderColor: 'divider',
          }}
          title="Connection Name"
        />
      );
    }
    return (
      <Chip
        label={
          <Box sx={{ display: 'flex', alignItems: 'center' }}>
            <DatabaseCylinderIcon sx={{ fontSize: 16, mr: 0.75 }} />
            No connection
          </Box>
        }
        size="small"
        sx={{
          mr: 1,
          fontWeight: 500,
          fontSize: 12,
          textTransform: 'none',
          bgcolor: 'background.paper',
          color: 'text.disabled',
          border: '1px solid',
          borderColor: 'divider',
          cursor: 'pointer',
          '&:hover': {
            bgcolor: 'action.hover',
          },
        }}
        title="Click to add database connection"
        onClick={(e) => {
          e.stopPropagation();
          handleAddConnection(project);
        }}
      />
    );
  };

  const renderProjectOptionsButton = (project: Project) => (
    <IconButton
      size="small"
      onClick={(e) => handleOpenMenu(e, project.id)}
      data-testid={`project-options-${project.name}`}
    >
      <MoreVertIcon />
    </IconButton>
  );

  const renderProjectListRow = (project: Project) => (
    <ProjectCard
      key={project.id}
      data-testid={`project-card-${project.name}`}
      data-project-name={project.name}
      onClick={() => handleOpenProject(project)}
    >
      <ProjectCardContent>
        {renderProjectIcon(project)}
        <ProjectInfo>
          <ProjectTitle variant="body1">{project.name}</ProjectTitle>
          <ProjectPath>{project.path || 'No path specified'}</ProjectPath>
          <ProjectGitDetails projectPath={project.path} />
          <ProjectDetailLine>{getProjectDatesLine(project)}</ProjectDetailLine>
        </ProjectInfo>
      </ProjectCardContent>
      <ProjectActions>
        {renderConnectionChip(project)}
        {renderProjectOptionsButton(project)}
      </ProjectActions>
    </ProjectCard>
  );

  const renderProjectGridCard = (project: Project) => (
    <ProjectGridCard
      key={project.id}
      data-testid={`project-card-${project.name}`}
      data-project-name={project.name}
      onClick={() => handleOpenProject(project)}
    >
      <ProjectGridCardHeader>
        {renderProjectIcon(project)}
        <ProjectTitle
          variant="body1"
          noWrap
          title={project.name}
          sx={{ flexGrow: 1, mb: 0 }}
        >
          {project.name}
        </ProjectTitle>
        {renderProjectOptionsButton(project)}
      </ProjectGridCardHeader>
      <ProjectPath title={project.path}>
        {project.path || 'No path specified'}
      </ProjectPath>
      <ProjectGitDetails projectPath={project.path} />
      <Box sx={{ mt: 'auto', pt: 1 }}>{renderConnectionChip(project)}</Box>
      <ProjectDetailLine sx={{ mt: 1 }}>
        {getProjectDatesLine(project)}
      </ProjectDetailLine>
    </ProjectGridCard>
  );

  const renderConditionalContent = () => {
    if (projects.length === 0) {
      return (
        <EmptyStateContainer>
          <EmptyStateIcon>
            <HelpOutlineIcon /> {/* Changed icon here */}
          </EmptyStateIcon>
          <EmptyStateTitle variant="h5">No Projects found</EmptyStateTitle>
          <EmptyStateDescription variant="body1">
            You don&apos;t have any projects yet.
          </EmptyStateDescription>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 2,
            }}
          >
            <Button
              variant="contained"
              color="primary"
              startIcon={<AddIcon />}
              onClick={() => setIsAddingProject(true)}
              sx={{ height: 40 }}
            >
              New Project
            </Button>
            <Button
              variant="outlined"
              color="primary"
              startIcon={<RocketLaunchIcon />}
              onClick={handleGetStarted}
              sx={{ height: 40 }}
            >
              Get Started
            </Button>
          </Box>
        </EmptyStateContainer>
      );
    }
    if (filteredProjects.length === 0) {
      return (
        <EmptyStateContainer>
          <EmptyStateIcon>
            <SearchOffIcon />
          </EmptyStateIcon>
          <EmptyStateTitle variant="h5">No Matching Projects</EmptyStateTitle>
          <EmptyStateDescription variant="body1">
            No projects match your search query.
          </EmptyStateDescription>
          <Button
            variant="contained"
            color="primary"
            startIcon={<AddIcon />}
            onClick={() => setIsAddingProject(true)}
            sx={{ height: 40 }}
          >
            New Project
          </Button>
        </EmptyStateContainer>
      );
    }
    const ProjectsLayout =
      projectsView === 'card' ? ProjectsCardGrid : ProjectsContainer;
    return (
      <ProjectsLayout data-testid="project-list">
        {filteredProjects.map((project) =>
          projectsView === 'card'
            ? renderProjectGridCard(project)
            : renderProjectListRow(project),
        )}

        <Menu
          anchorEl={menuAnchorEl}
          open={Boolean(menuAnchorEl)}
          onClose={handleCloseMenu}
          anchorOrigin={{
            vertical: 'bottom',
            horizontal: 'right',
          }}
          transformOrigin={{
            vertical: 'top',
            horizontal: 'right',
          }}
        >
          {!linkedConnectionOf(
            projects.find((p) => p.id === activeProjectId),
          ) && (
            <MenuItem
              onClick={() => {
                const project = projects.find((p) => p.id === activeProjectId);
                if (project) {
                  handleAddConnection(project);
                }
                handleCloseMenu();
              }}
            >
              <ListItemIcon>
                <Cable fontSize="small" color="primary" />
              </ListItemIcon>
              <ListItemText>Add Connection</ListItemText>
            </MenuItem>
          )}
          {linkedConnectionOf(
            projects.find((p) => p.id === activeProjectId),
          ) && (
            <MenuItem
              onClick={() => {
                const project = projects.find((p) => p.id === activeProjectId);
                if (project) {
                  handleRemoveConnection(project);
                }
                handleCloseMenu();
              }}
            >
              <ListItemIcon>
                <Cable fontSize="small" color="error" />
              </ListItemIcon>
              <ListItemText>Remove Connection</ListItemText>
            </MenuItem>
          )}
          <MenuItem
            onClick={handleRemoveProjectFromList}
            data-testid="context-menu-remove-from-list"
          >
            <ListItemIcon>
              <PlaylistRemoveIcon fontSize="small" color="warning" />
            </ListItemIcon>
            <ListItemText>Remove from List</ListItemText>
          </MenuItem>
          <MenuItem
            onClick={handleDeleteProject}
            data-testid="context-menu-delete"
          >
            <ListItemIcon>
              <DeleteIcon fontSize="small" color="error" />
            </ListItemIcon>
            <ListItemText>Delete</ListItemText>
          </MenuItem>
        </Menu>
      </ProjectsLayout>
    );
  };

  React.useEffect(() => {
    setDefaultProjectPath(settings?.projectsDirectory ?? '');
  }, [settings?.projectsDirectory]);

  return (
    <AppLayout>
      <ProjectSelectionContainer data-testid="project-selection">
        {isAddingProject ? (
          <NewProject
            key={startFrom?.key}
            startFrom={startFrom}
            defaultProjectPath={defaultProjectPath}
            setDefaultProjectPath={setDefaultProjectPath}
            newProject={newProject}
            setNewProject={setNewProject}
            projectType={newProjectType}
            setProjectType={setNewProjectType}
            include={newProjectInclude}
            setInclude={setNewProjectInclude}
            validateName={validateProjectName}
            selectedConnection={selectedConnection}
            setSelectedConnection={setSelectedConnection}
            connectionType={connectionType}
            setConnectionType={setConnectionType}
            isLoadingConnections={isLoadingConnections}
            connections={connections}
            datalakeInstances={datalakeInstances}
            isLoadingDatalakes={isLoadingDatalakes}
            navigate={navigate}
            getFiles={getFiles}
            handleAddProject={handleAddProject}
            setIsAddingProject={(isAdding) => {
              setIsAddingProject(isAdding);
              setStartFrom(null);
            }}
            renderConnectionIcon={renderConnectionIcon}
          />
        ) : (
          <>
            <ProjectsStickyHeader>
              <TaglineContainer>
                {/* <TaglineLogo src={logo} alt="RosettaDB Logo" /> */}
                <TaglineText>Manage your projects</TaglineText>
              </TaglineContainer>

              {afterOpen?.message && (
                <Alert severity="info" sx={{ mb: 2 }}>
                  {afterOpen.message}
                </Alert>
              )}

              <HeaderContainer>
                <SearchContainer>
                  <TextField
                    fullWidth
                    placeholder="Search Projects"
                    variant="outlined"
                    size="small"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    inputProps={{ 'data-testid': 'project-search-input' }}
                    slotProps={{
                      input: {
                        startAdornment: (
                          <InputAdornment position="start">
                            <SearchIcon color="action" />
                          </InputAdornment>
                        ),
                      },
                    }}
                  />
                </SearchContainer>
                <Box sx={{ display: 'flex', gap: 1 }}>
                  {!projects.some(
                    (p) => p.name === 'dbtstudio_getting_started',
                  ) && (
                    <Tooltip title="Import getting started example project">
                      <Button
                        variant="outlined"
                        color="primary"
                        onClick={handleGetStarted}
                        sx={{ height: 40 }}
                      >
                        <RocketLaunchIcon
                          sx={{ marginRight: 1 }}
                          fontSize="small"
                        />
                        Get Started
                      </Button>
                    </Tooltip>
                  )}
                  <Tooltip title="Clone from git repository...">
                    <Button
                      variant="contained"
                      color="primary"
                      onClick={() => setIsCloneModalOpen(true)}
                    >
                      <Icon
                        src={icons.git}
                        width={20}
                        height={20}
                        style={{ marginRight: 4 }}
                      />
                      Clone
                    </Button>
                  </Tooltip>
                  <Tooltip title="Import project from folder or compressed file...">
                    <Button
                      variant="contained"
                      color="primary"
                      data-testid="import-project-btn"
                      onClick={() => handleImportProject()}
                    >
                      <DriveFolderUploadIcon
                        sx={{ marginRight: 1 }}
                        fontSize="small"
                      />
                      Import
                    </Button>
                  </Tooltip>
                  <Tooltip title="Create a new project">
                    <Button
                      variant="contained"
                      color="primary"
                      startIcon={<AddIcon />}
                      onClick={() => setIsAddingProject(true)}
                      sx={{ height: 40 }}
                      data-testid="create-project-btn"
                    >
                      New
                    </Button>
                  </Tooltip>
                  <ViewToggle
                    view={projectsView}
                    onViewChange={handleProjectsViewChange}
                  />
                </Box>
              </HeaderContainer>
            </ProjectsStickyHeader>

            <Box
              sx={{
                flex: '1 0 auto',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              {renderConditionalContent()}
            </Box>
          </>
        )}

        <Dialog
          open={deleteDialogOpen}
          onClose={() => setDeleteDialogOpen(false)}
          aria-labelledby="alert-dialog-title"
          aria-describedby="alert-dialog-description"
        >
          <DialogTitle id="alert-dialog-title">Delete Project</DialogTitle>
          <DialogContent>
            <DialogContentText id="alert-dialog-description">
              Are you sure you want to delete the project &quot;
              {projectToDelete?.name}
              &quot;? This action cannot be undone.
            </DialogContentText>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDeleteDialogOpen(false)} color="primary">
              Cancel
            </Button>
            <Button
              onClick={confirmDeleteProject}
              color="error"
              variant="contained"
              autoFocus
              data-testid="confirm-delete-btn"
            >
              Delete
            </Button>
          </DialogActions>
        </Dialog>
        <Dialog
          open={removeFromListDialogOpen}
          onClose={() => setRemoveFromListDialogOpen(false)}
          aria-labelledby="remove-from-list-dialog-title"
          aria-describedby="remove-from-list-dialog-description"
        >
          <DialogTitle id="remove-from-list-dialog-title">
            Remove Project from List
          </DialogTitle>
          <DialogContent>
            <DialogContentText id="remove-from-list-dialog-description">
              Are you sure you want to remove &quot;
              {projectToRemoveFromList?.name}
              &quot; from Studio? The project folder on disk will not be
              deleted, and you can re-add it later.
            </DialogContentText>
          </DialogContent>
          <DialogActions>
            <Button
              onClick={() => setRemoveFromListDialogOpen(false)}
              color="primary"
            >
              Cancel
            </Button>
            <Button
              onClick={confirmRemoveProjectFromList}
              color="warning"
              variant="contained"
              autoFocus
              data-testid="confirm-remove-from-list-btn"
            >
              Remove
            </Button>
          </DialogActions>
        </Dialog>
        <GetStartedModal
          isOpen={isGetStartedModalOpen}
          onClose={() => setIsGetStartedModalOpen(false)}
        />
        {isCloneModalOpen && (
          <CloneRepoModal
            isOpen={isCloneModalOpen}
            onClose={() => setIsCloneModalOpen(false)}
          />
        )}
        <AddConnectionModal
          isOpen={isAddConnectionModalOpen}
          onClose={handleConnectionModalClose}
          project={selectedProjectForConnection}
          connections={connections.filter((connection) =>
            projectTypeOf(selectedProjectForConnection).acceptsConnection(
              connection.connection.type,
            ),
          )}
          onSuccess={() => {
            // Projects will be automatically refreshed via React Query
          }}
          onUpdateProject={updateProject}
        />
      </ProjectSelectionContainer>
    </AppLayout>
  );
};

export default SelectProject;
