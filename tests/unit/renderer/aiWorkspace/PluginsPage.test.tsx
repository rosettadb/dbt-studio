import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { PluginsPage } from '../../../../src/renderer/components/aiWorkspace/PluginsPage';

// The Plugins page of the AI workspace: the pages the settings have for
// skills, MCP servers and extensions, in one place.

jest.mock('../../../../src/renderer/components/settings/SkillsTab', () => ({
  SkillsTab: () => <div>The skills of the settings</div>,
}));
jest.mock('../../../../src/renderer/components/settings/MCPServersTab', () => ({
  MCPServersTab: () => <div>The MCP servers of the settings</div>,
}));
jest.mock(
  '../../../../src/renderer/components/settings/ExtensionsSettings',
  () => ({
    ExtensionsSettings: () => <div>The extensions of the settings</div>,
  }),
);
jest.mock('../../../../src/renderer/components/settings/SettingsLayout', () => ({
  settingsTabsSx: {},
}));

describe('PluginsPage', () => {
  it('opens on the skills', () => {
    render(<PluginsPage />);

    expect(screen.getByText('Plugins')).toBeVisible();
    expect(
      screen.getAllByRole('tab').map((tab) => tab.textContent),
    ).toEqual(['Skills', 'MCP Servers', 'Extensions']);
    expect(screen.getByRole('tab', { name: 'Skills' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByText('The skills of the settings')).toBeVisible();
    expect(screen.queryByText('The MCP servers of the settings')).toBeNull();
    expect(screen.queryByText('The extensions of the settings')).toBeNull();
  });

  it('shows the MCP servers and the extensions from their tabs', () => {
    render(<PluginsPage />);

    fireEvent.click(screen.getByRole('tab', { name: 'MCP Servers' }));
    expect(screen.getByText('The MCP servers of the settings')).toBeVisible();
    expect(screen.queryByText('The skills of the settings')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Extensions' }));
    expect(screen.getByText('The extensions of the settings')).toBeVisible();
    expect(screen.queryByText('The MCP servers of the settings')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Skills' }));
    expect(screen.getByText('The skills of the settings')).toBeVisible();
  });

  it('is not a form: nothing on it is submitted', () => {
    const { container } = render(<PluginsPage />);

    expect(container.querySelector('form')).toBeNull();
  });
});
