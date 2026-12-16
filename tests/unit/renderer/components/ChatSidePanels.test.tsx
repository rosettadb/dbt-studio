import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  ChatSidePanelButtons,
  ChatSidePanelPane,
} from '../../../../src/renderer/components/chat/ChatSidePanels';
import type {
  ChatContext,
  ChatSidePanel,
} from '../../../../src/renderer/components/chat/contributions/types';

const Icon = () => <svg />;

const panels: ChatSidePanel[] = [
  {
    id: 'acme.results',
    title: 'Results',
    icon: Icon,
    Component: ({ scope }) => <span>Results of the {scope} chat</span>,
  },
  {
    id: 'acme.notes',
    title: 'Notes',
    icon: Icon,
    Component: () => <span>Notes</span>,
  },
];

const context: ChatContext = {
  scope: 'studio',
  toolMode: 'agent',
  isStreaming: false,
};

describe('side panels of the full-window chat', () => {
  it('has a button per panel that says which one is open', () => {
    const onToggle = jest.fn();
    render(
      <ChatSidePanelButtons
        panels={panels}
        openId="acme.notes"
        onToggle={onToggle}
      />,
    );

    expect(
      screen
        .getByRole('button', { name: 'Notes' })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    const results = screen.getByRole('button', { name: 'Results' });
    expect(results.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(results);
    expect(onToggle).toHaveBeenCalledWith('acme.results');
  });

  it('shows the open panel with what the chat is about, and closes it', () => {
    const onClose = jest.fn();
    render(
      <ChatSidePanelPane
        panel={panels[0]}
        context={context}
        onClose={onClose}
      />,
    );

    expect(screen.getByRole('complementary', { name: 'Results' })).toBeTruthy();
    expect(screen.getByText('Results of the studio chat')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Close panel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
