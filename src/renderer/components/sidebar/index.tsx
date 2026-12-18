import React from 'react';
import {
  Box,
  IconButton,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Tooltip,
} from '@mui/material';
import { alpha, useTheme } from '@mui/material/styles';
import { useLocation } from 'react-router-dom';
import { CollapseLeftIcon } from './collapse-icons';
import { useAgentWorkPlaces } from './useAgentWorkPlaces';
import {
  AI_WORKSPACE_ITEM_ID,
  useNavigationItems,
  type SidebarItem,
} from './elements';
import { isNavigationItemActive } from '../../../extensionHost/renderer/contributions.renderer';
import {
  ACTIVITY_BAR_COLLAPSED_WIDTH,
  ACTIVITY_BAR_EXPANDED_WIDTH,
  ActivityBar,
  ActivityBarHeader,
  SidebarContent,
  SidebarPanelHeader,
  StyledDrawer,
  StyledNavLink,
} from './styles';
import { useAppContext } from '../../hooks';
import { useGetSelectedProject } from '../../controllers';
import { logo, rosettaIcon } from '../../../../assets';

type Props = {
  content?: React.ReactNode;
  /** Keeps the panel folded (the AI workspace has its own sidebar). */
  isPanelHidden?: boolean;
  panelHeaderLeft?: React.ReactNode;
  panelTitle?: string;
  /**
   * Opens the AI workspace, or its conversation when it shows its settings.
   * Its item does not go to a route of its own: the screen behind the
   * workspace stays as it is.
   */
  onOpenAiWorkspace?: () => void;
};

const useNoTargetPath = (): string | undefined => undefined;

type SidebarNavItemProps = {
  element: SidebarItem;
  isActive: boolean;
  isBarExpanded: boolean;
  /**
   * The AI workspace is open over the screen of the route: the colour of
   * the link follows `isActive`, not the route.
   */
  isAiWorkspaceOpen?: boolean;
  onClick?: (event: React.MouseEvent<HTMLAnchorElement>) => void;
  /**
   * How many answers of the assistant finished work there since its screen
   * was shown: it blinks with each, and keeps a dot while there are any.
   */
  newsCount?: number;
};

// Animations are left out for those who asked for less motion.
const lessMotion = '@media (prefers-reduced-motion: reduce)';

// One activity-bar entry. A component of its own so an item's
// `useTargetPath` hook runs in a stable place.
const SidebarNavItem: React.FC<SidebarNavItemProps> = ({
  element,
  isActive,
  isBarExpanded,
  isAiWorkspaceOpen = false,
  onClick,
  newsCount = 0,
}) => {
  const theme = useTheme();
  const isDisabled = element.disabled;
  const hasNews = newsCount > 0;
  // The row lights up twice.
  const newsBlink = {
    '0%, 100%': { backgroundColor: 'transparent' },
    '50%': { backgroundColor: alpha(theme.palette.primary.main, 0.3) },
  };
  // An item can supply a hook for where it opens (the data lake reopens the
  // page that was open last); otherwise it opens its own path.
  const useTargetPath = element.useTargetPath ?? useNoTargetPath;
  const targetPath = useTargetPath() ?? element.path;

  const listItem = (
    <ListItem
      sx={{
        cursor: isDisabled ? 'not-allowed' : 'pointer',
        m: 0,
        opacity: isDisabled ? 0.5 : 1,
        backgroundColor: isActive ? theme.palette.divider : 'transparent',
        '&:hover': {
          backgroundColor: isDisabled
            ? 'transparent'
            : theme.palette.action.hover,
        },
        transition: 'all 0.2s ease',
        // New work there: the row lights up twice, then the dot stays.
        ...(hasNews && {
          '@keyframes navItemNews': newsBlink,
          '@keyframes navItemNewsAgain': newsBlink,
          // Another name each time, so the next answer blinks it again.
          animation: `${newsCount % 2 ? 'navItemNews' : 'navItemNewsAgain'} 0.6s ease-in-out 2`,
          [lessMotion]: { animation: 'none' },
        }),
        pointerEvents: isDisabled ? 'none' : 'auto',
        py: 0,
        minHeight: 48,
        // 6px left keeps the expanded icon centre (~28px) where it sits in the collapsed bar
        pl: isBarExpanded ? 0.75 : 0,
        pr: isBarExpanded ? 1 : 0,
        justifyContent: isBarExpanded ? undefined : 'center',
      }}
    >
      <ListItemIcon
        sx={{
          cursor: isDisabled ? 'not-allowed' : 'pointer',
          opacity: isDisabled ? 0.5 : 1,
          minWidth: isBarExpanded ? 44 : 0,
          width: isBarExpanded ? 44 : undefined,
          justifyContent: 'center',
          position: 'relative',
          '& > *': { transform: 'scale(1.08)' },
        }}
      >
        <element.icon />
        {hasNews && (
          <Box
            component="span"
            sx={{
              position: 'absolute',
              top: -2,
              right: isBarExpanded ? 8 : -4,
              width: 8,
              height: 8,
              borderRadius: '50%',
              bgcolor: 'primary.main',
              border: `2px solid ${theme.palette.background.paper}`,
              transform: 'none !important',
            }}
          />
        )}
      </ListItemIcon>
      {isBarExpanded && (
        <ListItemText
          primary={element.label}
          primaryTypographyProps={{
            fontSize: 13,
            noWrap: true,
          }}
        />
      )}
    </ListItem>
  );

  const tooltip = hasNews
    ? `${element.label}: new work from the assistant`
    : element.label;

  const wrapped = (
    <StyledNavLink
      to={targetPath}
      onClick={onClick}
      // Also when the bar is expanded and there is no tooltip.
      aria-label={tooltip}
      sx={
        isAiWorkspaceOpen
          ? { '&, &.active': { color: isActive ? 'primary.main' : 'grey.600' } }
          : undefined
      }
      data-testid={element.testId}
      style={{
        cursor: 'pointer',
        pointerEvents: isDisabled ? 'none' : 'auto',
      }}
    >
      {listItem}
    </StyledNavLink>
  );

  if (isBarExpanded) {
    return wrapped;
  }

  return (
    <Tooltip title={tooltip} placement="right" arrow>
      {wrapped}
    </Tooltip>
  );
};

export const Sidebar: React.FC<Props> = ({
  content,
  isPanelHidden = false,
  panelHeaderLeft,
  panelTitle,
  onOpenAiWorkspace,
}) => {
  const theme = useTheme();
  const { data: selectedProject } = useGetSelectedProject();
  const {
    isSidebarOpen,
    setIsSidebarOpen,
    isAiWorkspace = false,
    setIsAiWorkspace,
  } = useAppContext();
  const location = useLocation();

  const [isBarExpanded, setIsBarExpanded] = React.useState(false);

  const isProjectSelected = Boolean(selectedProject?.id);

  const { main: mainElements, bottom: bottomElements } =
    useNavigationItems(isProjectSelected);

  const activityBarWidth = isBarExpanded
    ? ACTIVITY_BAR_EXPANDED_WIDTH
    : ACTIVITY_BAR_COLLAPSED_WIDTH;

  const isPanelOpen = Boolean(content) && isSidebarOpen && !isPanelHidden;

  // While the AI workspace is shown its item is the active one. Any other
  // item leaves it, also the one of the screen behind it.
  const isItemActive = (element: SidebarItem) =>
    isAiWorkspace
      ? element.id === AI_WORKSPACE_ITEM_ID
      : isNavigationItemActive(element, location.pathname);
  // The screen in view has no news: it is seen.
  const shownItemId = [...mainElements, ...bottomElements].find(
    isItemActive,
  )?.id;
  const withNews = useAgentWorkPlaces(shownItemId);
  const handleItemClick =
    (element: SidebarItem) => (event: React.MouseEvent<HTMLAnchorElement>) => {
      if (element.id === AI_WORKSPACE_ITEM_ID) {
        // Outside the window of the screens its route opens it.
        if (!onOpenAiWorkspace) return;
        // The workspace opens over the screen that is shown, which stays
        // mounted with what is open in it.
        event.preventDefault();
        onOpenAiWorkspace();
        return;
      }
      if (isAiWorkspace) setIsAiWorkspace?.(false);
    };

  // Auto-collapse sidebar panel when on Home (/app) and auto-expand when navigating to any module
  React.useEffect(() => {
    if (location.pathname === '/app') {
      setIsSidebarOpen(false);
    } else {
      setIsSidebarOpen(true);
    }
    setIsBarExpanded(false);
  }, [location.pathname, setIsSidebarOpen]);

  return (
    <StyledDrawer
      variant="permanent"
      open={isPanelOpen}
      activityBarWidth={activityBarWidth}
      data-testid="sidebar"
      data-tour="tour-sidebar-nav"
    >
      <ActivityBar expanded={isBarExpanded}>
        <ActivityBarHeader>
          {isBarExpanded ? (
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
                px: 1,
              }}
            >
              <img
                src={logo}
                alt="Logo"
                style={{ height: 32, objectFit: 'contain', marginTop: 4 }}
              />
              <IconButton
                size="small"
                onClick={() => setIsBarExpanded(false)}
                sx={{ opacity: 0.6, '&:hover': { opacity: 1 } }}
              >
                <CollapseLeftIcon />
              </IconButton>
            </Box>
          ) : (
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '100%',
                gap: 0.25,
                cursor: 'pointer',
                height: '100%',
                '&:hover': { backgroundColor: theme.palette.action.hover },
                transition: 'background-color 0.15s ease',
              }}
              onClick={() => setIsBarExpanded(true)}
            >
              <img
                src={rosettaIcon}
                alt="Icon"
                style={{ width: 22, height: 22 }}
              />
            </Box>
          )}
        </ActivityBarHeader>

        {/* Main items */}
        <Box sx={{ flex: 1 }}>
          <List sx={{ width: '100%', pt: 0.5 }}>
            {mainElements.map((el) => (
              <SidebarNavItem
                key={el.id}
                element={el}
                isActive={isItemActive(el)}
                isBarExpanded={isBarExpanded}
                isAiWorkspaceOpen={isAiWorkspace}
                onClick={handleItemClick(el)}
                newsCount={withNews.get(el.id)}
              />
            ))}
          </List>
        </Box>

        <List sx={{ width: '100%', pb: 0.5 }}>
          {bottomElements.map((el) => (
            <SidebarNavItem
              key={el.id}
              element={el}
              isActive={isItemActive(el)}
              isBarExpanded={isBarExpanded}
              isAiWorkspaceOpen={isAiWorkspace}
              onClick={handleItemClick(el)}
              newsCount={withNews.get(el.id)}
            />
          ))}
        </List>
      </ActivityBar>

      {content && (
        <SidebarContent open={isPanelOpen}>
          <SidebarPanelHeader>
            {panelHeaderLeft && (
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 0.5,
                  ml: 0.5,
                  // Lets a long picker name shrink to an ellipsis
                  flex: 1,
                  minWidth: 0,
                }}
              >
                {panelHeaderLeft}
              </Box>
            )}
            {!panelHeaderLeft && panelTitle && (
              <Box
                sx={{
                  ml: 1.5,
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                  color: theme.palette.text.secondary,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {panelTitle}
              </Box>
            )}
            <Tooltip title="Close panel" placement="bottom" arrow>
              <IconButton
                size="small"
                onClick={() => setIsSidebarOpen(false)}
                sx={{
                  ml: 'auto',
                  flexShrink: 0,
                  opacity: 0.6,
                  '&:hover': { opacity: 1 },
                }}
              >
                <CollapseLeftIcon />
              </IconButton>
            </Tooltip>
          </SidebarPanelHeader>
          <Box sx={{ flex: 1, overflow: 'hidden' }}>{content}</Box>
        </SidebarContent>
      )}
    </StyledDrawer>
  );
};
