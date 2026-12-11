import React from 'react';
import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from 'react-query';
import { useRefreshOnProjectsChanged } from '../../../../src/renderer/controllers/projects.controller';
import { QUERY_KEYS } from '../../../../src/renderer/config/constants';

const mockOff = jest.fn();
let mockListener: (() => void) | undefined;

jest.mock('../../../../src/renderer/services', () => ({
  projectsServices: {
    onProjectsChanged: jest.fn((listener: () => void) => {
      mockListener = listener;
      return mockOff;
    }),
  },
}));

const Probe: React.FC = () => {
  useRefreshOnProjectsChanged();
  return null;
};

describe('useRefreshOnProjectsChanged', () => {
  it('reads the projects again when the main process says they changed, until it unmounts', () => {
    const queryClient = new QueryClient();
    const invalidate = jest
      .spyOn(queryClient, 'invalidateQueries')
      .mockResolvedValue(undefined);

    const { unmount } = render(
      <QueryClientProvider client={queryClient}>
        <Probe />
      </QueryClientProvider>,
    );
    expect(invalidate).not.toHaveBeenCalled();

    act(() => mockListener?.());

    expect(invalidate).toHaveBeenCalledWith([QUERY_KEYS.GET_SELECTED_PROJECT]);
    expect(invalidate).toHaveBeenCalledWith([QUERY_KEYS.GET_PROJECTS]);

    unmount();
    expect(mockOff).toHaveBeenCalledTimes(1);
  });
});
