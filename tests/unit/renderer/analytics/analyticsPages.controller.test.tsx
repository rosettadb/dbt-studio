import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from 'react-query';
import { useGetAnalyticsPages } from '../../../../src/extensions/analytics/renderer/analyticsPages.controller';
import { AnalyticsPagesService } from '../../../../src/extensions/analytics/renderer/analyticsPages.service';

// The page list of a connection is read again after the AI agent wrote a
// page that is not open in an editor (it writes those straight to the store).

jest.mock(
  '../../../../src/extensions/analytics/renderer/analyticsPages.service',
  () => ({
    AnalyticsPagesService: { list: jest.fn(), onChanged: jest.fn() },
  }),
);

const list = AnalyticsPagesService.list as jest.Mock;
const onChanged = AnalyticsPagesService.onChanged as jest.Mock;

const wrapper = ({ children }: { children: React.ReactNode }) => {
  const client = React.useMemo(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    [],
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};

describe('useGetAnalyticsPages', () => {
  const stopListening = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    onChanged.mockReturnValue(stopListening);
  });

  it('reads the list again when the agent changed a page of its connection', async () => {
    list.mockResolvedValueOnce([{ id: 'p1', markdownContent: '# Old' }]);
    const { result, unmount } = renderHook(() => useGetAnalyticsPages('c1'), {
      wrapper,
    });
    await waitFor(() =>
      expect(result.current.data).toEqual([
        { id: 'p1', markdownContent: '# Old' },
      ]),
    );
    const changed = onChanged.mock.calls[0][0];

    // A page of another connection: nothing to read again
    act(() => changed({ connectionId: 'c2', pageId: 'p9' }));
    expect(list).toHaveBeenCalledTimes(1);

    list.mockResolvedValueOnce([{ id: 'p1', markdownContent: '# New' }]);
    act(() => changed({ connectionId: 'c1', pageId: 'p1' }));

    await waitFor(() =>
      expect(result.current.data).toEqual([
        { id: 'p1', markdownContent: '# New' },
      ]),
    );
    expect(list).toHaveBeenCalledTimes(2);

    unmount();
    expect(stopListening).toHaveBeenCalledTimes(1);
  });

  it('does not listen while no connection is picked', () => {
    renderHook(() => useGetAnalyticsPages(undefined), { wrapper });

    expect(onChanged).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
  });
});
