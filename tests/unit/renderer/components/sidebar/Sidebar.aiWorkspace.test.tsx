import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { Sidebar } from '../../../../../src/renderer/components/sidebar';

// The AI workbench is an item of the left sidebar, right under Flows, and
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

let mockWithNews = new Map<string, number>();
const mockUseAgentWorkPlaces = jest.fn();
jest.mock(
  '../../../../../src/renderer/components/sidebar/useAgentWorkPlaces',
  () => ({
    useAgentWorkPlaces: (shownItemId: string | undefined) => {
      mockUseAgentWorkPlaces(shownItemId);
      return mockWithNews;
    },
  }),
);

const onOpenAiWorkspace = jest.fn();
let shownPath = '';
const ShownPath = () => {
  shownPath = useLocation().pathname;
  return null;
};

const renderSidebar = (pathname = '/app/flows') =>
  render(
    <MemoryRouter initialEntries={[pathname]}>
      <Sidebar
        content={<div>Panel of the screen</div>}
        onOpenAiWorkspace={onOpenAiWorkspace}
      />
      <ShownPath />
    </MemoryRouter>,
  );

const item = (testId: string) => screen.getByTestId(`nav-item-${testId}`);

beforeEach(() => {
  jest.clearAllMocks();
  // The icons of the items load their SVG.
  (global.fetch as jest.Mock).mockResolvedValue({ text: async () => '' });
  mockAppContext.isAiWorkspace = false;
  mockWithNews = new Map();
});

describe('the AI Workbench item of the sidebar', () => {
  it('is right under Flows, and links to the workspace route', () => {
    renderSidebar();

    const ids = screen
      .getAllByTestId(/^nav-item-/u)
      .map((element) => element.dataset.testid);
    expect(ids.indexOf('nav-item-ai-workspace')).toBe(
      ids.indexOf('nav-item-flows') + 1,
    );
    expect(item('ai-workspace')).toHaveAttribute('href', '/app/ai-workspace');
    expect(item('ai-workspace')).toHaveAccessibleName('AI Workbench');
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

  it('opens the workspace over the screen that is shown, without going to its route', () => {
    renderSidebar('/app/flows');

    fireEvent.click(item('ai-workspace'));

    expect(onOpenAiWorkspace).toHaveBeenCalledTimes(1);
    expect(shownPath).toBe('/app/flows');
    expect(mockAppContext.setIsAiWorkspace).not.toHaveBeenCalled();
  });

  it('goes to the workspace route outside the window of the screens (the project picker)', () => {
    render(
      <MemoryRouter initialEntries={['/app/flows']}>
        <Sidebar content={<div>Panel of the screen</div>} />
        <ShownPath />
      </MemoryRouter>,
    );

    fireEvent.click(item('ai-workspace'));

    expect(shownPath).toBe('/app/ai-workspace');
    expect(mockAppContext.setIsAiWorkspace).not.toHaveBeenCalled();
  });

  it('leaves the workspace for another item, also the one of the screen behind it', () => {
    mockAppContext.isAiWorkspace = true;
    renderSidebar('/app/flows');

    fireEvent.click(item('ai-workspace'));
    expect(mockAppContext.setIsAiWorkspace).not.toHaveBeenCalled();
    expect(onOpenAiWorkspace).toHaveBeenCalledTimes(1);

    fireEvent.click(item('flows'));
    expect(mockAppContext.setIsAiWorkspace).toHaveBeenCalledWith(false);
  });

  it('leaves alone a click outside the workspace', () => {
    renderSidebar('/app/flows');

    fireEvent.click(item('connections'));

    expect(mockAppContext.setIsAiWorkspace).not.toHaveBeenCalled();
  });

  it('says where the assistant left new work', () => {
    mockWithNews = new Map([['flows', 1]]);
    renderSidebar('/app');

    expect(item('flows')).toHaveAccessibleName(
      'Flows: new work from the assistant',
    );
    expect(item('data-lake')).toHaveAccessibleName('DataLake');
  });

  it('says so also when the bar is expanded and there is no tooltip', () => {
    mockWithNews = new Map([['flows', 1]]);
    renderSidebar('/app');

    fireEvent.click(screen.getByAltText('Icon'));

    expect(screen.getByText('Flows')).toBeVisible();
    expect(item('flows')).toHaveAccessibleName(
      'Flows: new work from the assistant',
    );
  });

  it('blinks again for the next answer, while the dot is already there', () => {
    const blinkOf = () =>
      getComputedStyle(item('flows').firstElementChild as Element).animation;
    mockWithNews = new Map([['flows', 1]]);
    const { rerender } = renderSidebar('/app');
    const first = blinkOf();

    mockWithNews = new Map([['flows', 2]]);
    rerender(
      <MemoryRouter initialEntries={['/app']}>
        <Sidebar
          content={<div>Panel of the screen</div>}
          onOpenAiWorkspace={onOpenAiWorkspace}
        />
      </MemoryRouter>,
    );

    expect(first).toMatch(/navItemNews/u);
    expect(blinkOf()).toMatch(/navItemNews/u);
    expect(blinkOf()).not.toBe(first);
  });
});
