import React from 'react';
import { act, render, screen } from '@testing-library/react';

import SelectProject from '../../../../src/renderer/screens/selectProject';
import { newProjectSources } from '../../../../src/extensionHost/renderer/contributions.renderer';
import { defaultTemplateItems } from '../../../../src/shared/projectTypes';

const mockNavigate = jest.fn();
const mockUseLocation = jest.fn();
const mockNewProject = jest.fn();
const mockSelectProject = jest.fn();
const mockRefetchProjects = jest.fn();

jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => mockUseLocation(),
}));

jest.mock('../../../../src/renderer/controllers', () => {
  const mutation = () => ({ mutate: jest.fn(), mutateAsync: jest.fn() });
  return {
    useDeleteProject: mutation,
    useRemoveProjectFromList: mutation,
    useFilePicker: mutation,
    useSelectProject: () => ({ mutateAsync: mockSelectProject }),
    useUpdateProject: mutation,
    useGetConnections: () => ({ data: [], isLoading: false }),
    useDuckLakeInstances: () => ({ data: [], isLoading: false }),
    useGetSettings: () => ({ data: { projectsDirectory: '/projects' } }),
    useGetProjects: () => ({
      data: [{ id: '1', name: 'alpha_project', path: '/projects/alpha' }],
      refetch: mockRefetchProjects,
    }),
    useGetProjectGitSummary: () => ({ data: undefined, isLoading: false }),
  };
});

jest.mock('../../../../src/renderer/services', () => ({
  projectsServices: {},
  connectorsServices: {},
}));

jest.mock('../../../../src/renderer/components', () => ({
  AddConnectionModal: () => null,
  CloneRepoModal: () => null,
  GetStartedModal: () => null,
  NewProject: (props: any) => {
    mockNewProject(props);
    return 'new project form';
  },
  Icon: () => null,
}));

jest.mock('../../../../src/renderer/layouts', () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock('../../../../src/connections/registry.renderer', () => ({
  connectionIcon: () => undefined,
}));

jest.mock('../../../../assets', () => ({
  icons: {},
}));

// The Dashboard New Project button arrives with only startNewProject (no
// pipeline mode). The form opens, and the request is cleared from history so
// going Back doesn't reopen it.
describe('Projects page new project form on arrival', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('opens the form and clears the request when asked to', () => {
    mockUseLocation.mockReturnValue({
      pathname: '/app/select-project',
      state: { startNewProject: true },
    });

    render(<SelectProject />);

    expect(screen.getByText('new project form')).toBeInTheDocument();
    expect(screen.queryByText('alpha_project')).not.toBeInTheDocument();
    expect(mockNavigate).toHaveBeenCalledWith('/app/select-project', {
      replace: true,
      state: {},
    });
  });

  it('shows the project list on a normal visit', () => {
    mockUseLocation.mockReturnValue({
      pathname: '/app/select-project',
      state: null,
    });

    render(<SelectProject />);

    expect(screen.getByText('alpha_project')).toBeInTheDocument();
    expect(screen.queryByText('new project form')).not.toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('opens the form on what a link from a website brought', () => {
    const source = newProjectSources.add({
      id: 'hub',
      projectType: () => 'analytics',
    } as any);
    const startFrom = { sourceId: 'hub', selected: { id: 'titanic' } };
    mockUseLocation.mockReturnValue({
      pathname: '/app/select-project',
      key: 'link-1',
      state: { startFrom },
    });

    render(<SelectProject />);

    expect(screen.getByText('new project form')).toBeInTheDocument();
    // The items are those of the product's type: Back leads to a blank
    // project of it.
    expect(mockNewProject).toHaveBeenLastCalledWith(
      expect.objectContaining({
        startFrom: { ...startFrom, key: 'link-1' },
        projectType: 'analytics',
        include: defaultTemplateItems('analytics'),
      }),
    );
    expect(mockNavigate).toHaveBeenCalledWith('/app/select-project', {
      replace: true,
      state: {},
    });
    source.dispose();
  });

  it('stays on a newer link when the project of an older one is ready', async () => {
    const source = newProjectSources.add({
      id: 'hub',
      projectType: () => 'analytics',
    } as any);
    const openLink = (key: string) =>
      mockUseLocation.mockReturnValue({
        pathname: '/app/select-project',
        key,
        state: { startFrom: { sourceId: 'hub', selected: { id: key } } },
      });
    const wizard = () => mockNewProject.mock.lastCall[0];
    openLink('older');
    const { rerender } = render(<SelectProject />);
    act(() => wizard().setNewProject({ name: 'older_project' }));

    let finish: (value: unknown) => void = () => {};
    let creating: Promise<void> | undefined;
    act(() => {
      creating = wizard().handleAddProject(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
    });
    openLink('newer');
    rerender(<SelectProject />);
    act(() => wizard().setNewProject({ name: 'newer_project' }));
    await act(async () => {
      finish({ id: '9', name: 'older_project' });
      await creating;
    });

    expect(screen.getByText('new project form')).toBeInTheDocument();
    expect(wizard()).toMatchObject({
      startFrom: { key: 'newer' },
      newProject: { name: 'newer_project' },
      projectType: 'analytics',
    });
    expect(mockSelectProject).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalledWith(
      '/app/dbt-project',
      expect.anything(),
    );
    // The project list still shows it.
    expect(mockRefetchProjects).toHaveBeenCalled();
    source.dispose();
  });
});
