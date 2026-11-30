import React from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from 'react-query';

import {
  useDeleteProject,
  useGetProjects,
} from '../../../../src/renderer/controllers/projects.controller';
import { projectsServices } from '../../../../src/renderer/services';
import { QUERY_KEYS } from '../../../../src/renderer/config/constants';

type Project = {
  id: string;
  name: string;
};

jest.mock('../../../../src/renderer/services', () => {
  return {
    projectsServices: {
      getProjects: jest.fn(),
      deleteProject: jest.fn(),
    },
  };
});

describe('useGetProjects', () => {
  const createWrapper = () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
        },
      },
    });

    const Wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => {
      return (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      );
    };

    return Wrapper;
  };

  it('should call projectsServices.getProjects and expose data', async () => {
    const projects: Project[] = [
      { id: '1', name: 'Project One' },
      { id: '2', name: 'Project Two' },
    ];

    const getProjectsMock =
      projectsServices.getProjects as unknown as jest.MockedFunction<
        typeof projectsServices.getProjects
      >;
    getProjectsMock.mockResolvedValue(projects as any);

    const { result } = renderHook(() => useGetProjects(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(projectsServices.getProjects).toHaveBeenCalledTimes(1);
    expect(result.current.data).toEqual(projects);
  });
});

describe('useDeleteProject', () => {
  // A project re-created at the same folder (e.g. Get Started again) must not
  // see the deleted project's cached git state, since git data is keyed by path.
  it('should clear cached git data and keep other cached data', async () => {
    const queryClient = new QueryClient();
    const projectPath = 'C:/projects/dbtstudio_getting_started';
    queryClient.setQueryData(
      [QUERY_KEYS.GIT_IS_INITIALIZED, projectPath],
      true,
    );
    queryClient.setQueryData([QUERY_KEYS.GIT_STATUSES, projectPath], []);
    queryClient.setQueryData([QUERY_KEYS.GIT_BRANCHES, projectPath], []);
    queryClient.setQueryData([QUERY_KEYS.GET_PROJECT_BY_ID, 'other'], {
      id: 'other',
    });

    (
      projectsServices.deleteProject as unknown as jest.MockedFunction<
        typeof projectsServices.deleteProject
      >
    ).mockResolvedValue(true);

    const Wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useDeleteProject(), {
      wrapper: Wrapper,
    });

    result.current.mutate({ id: 'deleted' });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(
      queryClient.getQueryData([QUERY_KEYS.GIT_IS_INITIALIZED, projectPath]),
    ).toBeUndefined();
    expect(
      queryClient.getQueryData([QUERY_KEYS.GIT_STATUSES, projectPath]),
    ).toBeUndefined();
    expect(
      queryClient.getQueryData([QUERY_KEYS.GIT_BRANCHES, projectPath]),
    ).toBeUndefined();
    expect(
      queryClient.getQueryData([QUERY_KEYS.GET_PROJECT_BY_ID, 'other']),
    ).toEqual({ id: 'other' });
  });
});
