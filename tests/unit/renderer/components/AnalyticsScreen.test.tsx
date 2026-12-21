import React from 'react';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AnalyticsScreen from '../../../../src/extensions/analytics/renderer/AnalyticsScreen';
import {
  forgetAnalyticsAgentWork,
  listenToAnalyticsAgentWork,
  useAnalyticsAgentWork,
} from '../../../../src/extensions/analytics/renderer/agentAnalyticsWork';

const STORAGE_KEY = 'dbt-studio:analytics-connection';

// The frame: the panel header, the side panel and the main area, in order.
jest.mock('../../../../src/extensionApi/studio/layout', () => ({
  AppLayout: ({ panelHeaderLeft, sidebarContent, children }: any) => (
    <div>
      <div data-testid="panel-header">{panelHeaderLeft}</div>
      <div data-testid="side-panel">{sidebarContent}</div>
      <div data-testid="main">{children}</div>
    </div>
  ),
}));
jest.mock('split-pane-react', () => ({
  __esModule: true,
  default: ({ children }: any) => <div>{children}</div>,
  Pane: ({ children }: any) => <div>{children}</div>,
}));
// The connection picker: one button per connection.
jest.mock('../../../../src/extensionApi/studio/components', () => ({
  buildConnectionDropdownItems: (connections: any[], lakes: any[]) => [
    ...connections.map((c) => ({ value: c.id, label: c.connection.name })),
    ...lakes.map((i) => ({ value: `ducklake-${i.id}`, label: i.name })),
  ],
  PanelHeaderDropdown: ({ items, value, placeholder, onSelect }: any) => (
    <div>
      <span>picked: {value ?? placeholder}</span>
      {items.map((item: any) => (
        <button
          key={item.value}
          type="button"
          onClick={() => onSelect(item.value)}
        >
          pick {item.label}
        </button>
      ))}
    </div>
  ),
}));
jest.mock('../../../../src/extensionApi/studio/controllers', () => ({
  useGetConnections: () => ({
    data: [
      { id: 'c1', connection: { name: 'Warehouse', type: 'postgres' } },
      { id: 'c2', connection: { name: 'Shop', type: 'duckdb' } },
    ],
    isSuccess: true,
  }),
  useDuckLakeInstances: () => ({
    data: [{ id: 'lake', name: 'Lake' }],
    isSuccess: true,
  }),
}));
jest.mock('../../../../src/extensionApi/studio/hooks', () => ({
  useLocalStorage: jest.requireActual(
    '../../../../src/renderer/hooks/useLocalStorage',
  ).default,
}));
jest.mock('../../../../src/extensionApi/studio/context', () => ({
  AppContext: jest.requireActual('react').createContext({
    selectedProject: { id: '7' },
    projects: [],
    isChatOpen: true,
    setIsChatOpen: () => undefined,
  }),
}));
jest.mock('../../../../src/extensionApi/studio/chat', () => ({
  ChatWindow: ({ scope, connectionId, pageId, projectId }: any) => (
    <span>
      assistant {scope} {String(connectionId)} {String(pageId)}{' '}
      {String(projectId)}
    </span>
  ),
}));
// The Analytics components have their own tests; here only what the screen
// passes to them matters.
jest.mock(
  '../../../../src/extensions/analytics/renderer/AnalyticsSidebar',
  () => ({
    AnalyticsSidebar: ({
      connectionId,
      connectionName,
      connectionType,
      activePageId,
      onOpenPage,
      onDeletePage,
    }: any) => (
      <div>
        <span>
          tree {connectionId} {connectionName} {connectionType} active:
          {String(activePageId)}
        </span>
        <button type="button" onClick={() => onOpenPage('p2')}>
          open p2
        </button>
        <button type="button" onClick={() => onDeletePage('p2')}>
          delete p2
        </button>
        <button type="button" onClick={() => onDeletePage('other')}>
          delete other
        </button>
      </div>
    ),
  }),
);
jest.mock(
  '../../../../src/extensions/analytics/renderer/AnalyticsEditor',
  () => ({
    AnalyticsEditor: ({ connectionId, pageId }: any) => (
      <span>
        editor {connectionId} {pageId}
      </span>
    ),
  }),
);
jest.mock(
  '../../../../src/extensions/analytics/renderer/bi/gallery/AnalyticsPagesGallery',
  () => ({
    AnalyticsPagesGallery: ({ connectionId, onOpenPage }: any) => (
      <button type="button" onClick={() => onOpenPage('p3')}>
        gallery [{connectionId}]
      </button>
    ),
  }),
);

// The main half's event about a page the assistant worked on, sent by hand.
let mockSendWork: (payload: unknown) => void = () => undefined;
jest.mock('../../../../src/extensions/analytics/renderer/ipc', () => ({
  ipc: {
    on: (_channel: string, listener: (payload: unknown) => void) => {
      mockSendWork = listener;
      return () => undefined;
    },
  },
}));

// `open` is what a chat sends the user to the screen with
// (`location.state.open`).
const renderScreen = (open?: { connectionId: string; pageId: string }) =>
  render(
    <MemoryRouter
      initialEntries={[{ pathname: '/app/analytics', state: { open } }]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <AnalyticsScreen />
    </MemoryRouter>,
  );

// The sidebar entry sends the user to `/app/analytics?connection=…&page=…`
// after the assistant worked on a page.
const renderScreenAt = (search: string) =>
  render(
    <MemoryRouter
      initialEntries={[{ pathname: '/app/analytics', search }]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <AnalyticsScreen />
    </MemoryRouter>,
  );

describe('The Analytics screen', () => {
  beforeEach(() => localStorage.clear());

  it('asks for a connection first, and still shows the gallery of examples', () => {
    renderScreen();

    expect(screen.getByText('picked: Select Connection')).toBeTruthy();
    expect(
      screen.getByText('Select a connection to view its Analytics pages'),
    ).toBeTruthy();
    expect(screen.getByText('gallery []')).toBeTruthy();
    expect(screen.queryByText(/^tree/)).toBeNull();
  });

  it('lists the pages of the picked connection and remembers it', () => {
    const first = renderScreen();
    fireEvent.click(screen.getByText('pick Warehouse'));

    expect(
      screen.getByText(/tree c1 Warehouse postgres active:null/),
    ).toBeTruthy();
    expect(screen.getByText('gallery [c1]')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')).toBe('c1');
    first.unmount();

    // Opened again, the screen is back on the same connection
    renderScreen();
    expect(screen.getByText('picked: c1')).toBeTruthy();
  });

  it('names a DuckLake instance by its instance name, with the ducklake type', () => {
    renderScreen();
    fireEvent.click(screen.getByText('pick Lake'));

    expect(screen.getByText(/tree ducklake-lake Lake ducklake/)).toBeTruthy();
  });

  it('opens a page from the side panel or the gallery, with the assistant on it', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify('c1'));
    renderScreen();
    expect(screen.getByText('assistant analytics c1 undefined 7')).toBeTruthy();

    fireEvent.click(screen.getByText('gallery [c1]'));
    expect(screen.getByText('editor c1 p3')).toBeTruthy();

    fireEvent.click(screen.getByText('open p2'));
    expect(screen.getByText('editor c1 p2')).toBeTruthy();
    expect(
      screen.getByText(/tree c1 Warehouse postgres active:p2/),
    ).toBeTruthy();
    expect(screen.getByText('assistant analytics c1 p2 7')).toBeTruthy();
  });

  it('goes back to the gallery when the open page is deleted, and only then', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify('c1'));
    renderScreen();
    fireEvent.click(screen.getByText('open p2'));

    fireEvent.click(screen.getByText('delete other'));
    expect(screen.getByText('editor c1 p2')).toBeTruthy();

    fireEvent.click(screen.getByText('delete p2'));
    expect(screen.getByText('gallery [c1]')).toBeTruthy();
  });

  it('closes the open page when the connection changes', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify('c1'));
    renderScreen();
    fireEvent.click(screen.getByText('open p2'));

    fireEvent.click(screen.getByText('pick Shop'));

    expect(screen.getByText(/tree c2 Shop duckdb active:null/)).toBeTruthy();
    expect(screen.getByText('gallery [c2]')).toBeTruthy();
  });

  it('forgets a remembered connection that no longer exists', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify('deleted'));
    renderScreen();

    expect(screen.getByText('picked: Select Connection')).toBeTruthy();
    expect(
      screen.getByText('Select a connection to view its Analytics pages'),
    ).toBeTruthy();
  });

  it('opens the page a chat sent the user to, on its connection', () => {
    // The screen was on another connection
    localStorage.setItem(STORAGE_KEY, JSON.stringify('c1'));
    renderScreen({ connectionId: 'c2', pageId: 'p7' });

    expect(screen.getByText(/tree c2 Shop duckdb active:p7/)).toBeTruthy();
    expect(screen.getByText('editor c2 p7')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')).toBe('c2');
  });

  it('opens a page of the connection it is already on', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify('c1'));
    renderScreen({ connectionId: 'c1', pageId: 'p7' });

    expect(screen.getByText('editor c1 p7')).toBeTruthy();
  });

  it('opens the page once: picking another connection afterwards closes it', () => {
    renderScreen({ connectionId: 'c2', pageId: 'p7' });
    expect(screen.getByText('editor c2 p7')).toBeTruthy();

    fireEvent.click(screen.getByText('pick Warehouse'));

    expect(
      screen.getByText(/tree c1 Warehouse postgres active:null/),
    ).toBeTruthy();
    expect(screen.queryByText(/^editor/)).toBeNull();
  });

  it('opens the page the sidebar entry asks for in its address, on its connection', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify('c1'));
    renderScreenAt('?connection=c2&page=p7');

    expect(screen.getByText(/tree c2 Shop duckdb active:p7/)).toBeTruthy();
    expect(screen.getByText('editor c2 p7')).toBeTruthy();
  });

  it('sends the sidebar entry back to the screen once the assistant’s page is open', () => {
    listenToAnalyticsAgentWork();
    const work = renderHook(() => useAnalyticsAgentWork());
    act(() => mockSendWork({ connectionId: 'c1', pageId: 'p2' }));
    localStorage.setItem(STORAGE_KEY, JSON.stringify('c1'));
    renderScreen();

    // Another page open: the entry still goes to the assistant's page
    fireEvent.click(screen.getByText('gallery [c1]'));
    expect(work.result.current).toEqual({ connectionId: 'c1', pageId: 'p2' });

    // Opened any way, here from the side panel
    fireEvent.click(screen.getByText('open p2'));
    expect(work.result.current).toBeNull();
  });

  it('keeps the assistant’s page when the same page id is open on another connection', () => {
    listenToAnalyticsAgentWork();
    const work = renderHook(() => useAnalyticsAgentWork());
    act(() => mockSendWork({ connectionId: 'c2', pageId: 'p2' }));
    localStorage.setItem(STORAGE_KEY, JSON.stringify('c1'));
    renderScreen();

    fireEvent.click(screen.getByText('open p2'));
    expect(work.result.current).toEqual({ connectionId: 'c2', pageId: 'p2' });

    act(() => forgetAnalyticsAgentWork({ connectionId: 'c2', pageId: 'p2' }));
  });
});
