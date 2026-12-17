import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Sidebar } from '../../../../../src/renderer/components/sidebar';

// The AI workspace is an item of the left sidebar, right under Flows, and
// the sidebar stays next to it. The icons say where the assistant works.

const mockAppContext = {
  isSidebarOpen: true,
  setIsSidebarOpen: jest.fn(),
  isAiWorkspace: false,
  setIsAiWorkspace: jest.fn(),
};
jest.mock('../../../../../src/renderer/hooks', () => ({
  useAppContext: () => mockAppContext,
}));
jest.mock('../../../../../src/renderer/controllers', () => ({
  useGetSelectedProject: () => ({ data: { id: 'p1' } }),
}));

let mockWorking = new Set<string>();
let mockWithNews = new Set<string>();
const mockUseAgentWorkPlaces = jest.fn();
jest.mock(
  '../../../../../src/renderer/components/sidebar/useAgentWorkPlaces',
  () => ({
    useAgentWorkPlaces: (shownItemId: string | undefined) => {
      mockUseAgentWorkPlaces(shownItemId);
      return { working: mockWorking, withNews: mockWithNews };
    },
  }),
);

const renderSidebar = (pathname = '/app/flows') =>
  render(
    <MemoryRouter initialEntries={[pathname]}>
      <Sidebar content={<div>Panel of the screen</div>} />
    </MemoryRouter>,
  );

const item = (testId: string) => screen.getByTestId(`nav-item-${testId}`);

beforeEach(() => {
  jest.clearAllMocks();
  // The icons of the items load their SVG.
  (global.fetch as jest.Mock).mockResolvedValue({ text: async () => '' });
  mockAppContext.isAiWorkspace = false;
  mockWorking = new Set();
  mockWithNews = new Set();
});

describe('the AI Workspace item of the sidebar', () => {
  it('is right under Flows, and opens the workspace route', () => {
    renderSidebar();

    const ids = screen
      .getAllByTestId(/^nav-item-/u)
      .map((element) => element.dataset.testid);
    expect(ids.indexOf('nav-item-ai-workspace')).toBe(
      ids.indexOf('nav-item-flows') + 1,
    );
    expect(item('ai-workspace')).toHaveAttribute('href', '/app/ai-workspace');
    expect(item('ai-workspace')).toHaveAccessibleName('AI Workspace');
  });

  it('counts the workspace as the screen in view while it is shown', () => {
    mockAppContext.isAiWorkspace = true;
    renderSidebar('/app/flows');

    expect(mockUseAgentWorkPlaces).toHaveBeenLastCalledWith('ai-workspace');
  });

  it('counts the screen of the route otherwise', () => {
    renderSidebar('/app/flows');

    expect(mockUseAgentWorkPlaces).toHaveBeenLastCalledWith('flows');
  });

  it('leaves the workspace for another item, also the one of the screen behind it', () => {
    mockAppContext.isAiWorkspace = true;
    renderSidebar('/app/flows');

    fireEvent.click(item('ai-workspace'));
    expect(mockAppContext.setIsAiWorkspace).not.toHaveBeenCalled();

    fireEvent.click(item('flows'));
    expect(mockAppContext.setIsAiWorkspace).toHaveBeenCalledWith(false);
  });

  it('leaves alone a click outside the workspace', () => {
    renderSidebar('/app/flows');

    fireEvent.click(item('connections'));

    expect(mockAppContext.setIsAiWorkspace).not.toHaveBeenCalled();
  });

  it('says where the assistant is working, and where it left new work', () => {
    mockWorking = new Set(['connections']);
    mockWithNews = new Set(['flows']);
    renderSidebar('/app');

    expect(item('connections')).toHaveAccessibleName(
      'Database Connections: the assistant is working here',
    );
    expect(item('flows')).toHaveAccessibleName(
      'Flows: new work from the assistant',
    );
    expect(item('data-lake')).toHaveAccessibleName('DataLake');
  });
});
