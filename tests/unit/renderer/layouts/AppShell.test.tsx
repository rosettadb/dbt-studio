import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AppShell } from '../../../../src/renderer/layouts/appLayout/AppShell';

const mockAppContext: {
  isAiWorkspace: boolean;
  setIsAiWorkspace: jest.Mock;
} = { isAiWorkspace: false, setIsAiWorkspace: jest.fn() };

jest.mock('../../../../src/renderer/hooks', () => ({
  useAppContext: () => mockAppContext,
}));
jest.mock('../../../../src/renderer/components', () => ({
  Sidebar: () => <nav>Sidebar</nav>,
  StatusBar: () => <footer>Status bar</footer>,
  Menu: () => <div>Top menu</div>,
}));
jest.mock('../../../../src/renderer/components/chat/ChatWindow', () => {
  const { useNavigate } = jest.requireActual('react-router-dom');
  return {
    ChatWindow: (props: { scope: string; variant: string }) => {
      const navigate = useNavigate();
      return (
        <div>
          <span>
            Chat {props.scope} {props.variant}
          </span>
          <button type="button" onClick={() => navigate('/app/settings')}>
            AI Settings
          </button>
        </div>
      );
    },
  };
});

const renderShell = () =>
  render(
    <MemoryRouter initialEntries={['/app/editor']}>
      <Routes>
        <Route path="/app" element={<AppShell />}>
          <Route path="editor" element={<div>Editor screen</div>} />
          <Route path="settings" element={<div>Settings screen</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );

const displayOf = (text: string, selector: string) =>
  (screen.getByText(text).closest(selector) as HTMLElement).style.display;

describe('AppShell and the AI workspace', () => {
  beforeEach(() => {
    mockAppContext.isAiWorkspace = false;
    mockAppContext.setIsAiWorkspace = jest.fn();
  });

  it('shows the screens and no full-window chat by default', () => {
    renderShell();

    expect(screen.getByText('Editor screen')).toBeTruthy();
    expect(displayOf('Editor screen', 'main')).toBe('');
    expect(screen.queryByText(/^Chat /u)).toBeNull();
    expect(mockAppContext.setIsAiWorkspace).not.toHaveBeenCalled();
  });

  it('shows the studio chat as the window and keeps the screens mounted, hidden', () => {
    mockAppContext.isAiWorkspace = true;
    renderShell();

    expect(screen.getByText('Chat studio workspace')).toBeTruthy();
    // Still mounted: what is open in a screen survives the way back.
    expect(screen.getByText('Editor screen')).toBeTruthy();
    expect(displayOf('Editor screen', 'main')).toBe('none');
    expect(screen.getByText('Status bar')).toBeTruthy();
    expect(mockAppContext.setIsAiWorkspace).not.toHaveBeenCalled();
  });

  it('goes back to the screens from its bar', () => {
    mockAppContext.isAiWorkspace = true;
    renderShell();

    fireEvent.click(screen.getByRole('button', { name: 'Back to screens' }));

    expect(mockAppContext.setIsAiWorkspace).toHaveBeenCalledWith(false);
  });

  it('leaves the workspace when something in the chat goes to a screen', () => {
    mockAppContext.isAiWorkspace = true;
    renderShell();

    fireEvent.click(screen.getByRole('button', { name: 'AI Settings' }));

    expect(screen.getByText('Settings screen')).toBeTruthy();
    expect(mockAppContext.setIsAiWorkspace).toHaveBeenCalledWith(false);
  });
});
