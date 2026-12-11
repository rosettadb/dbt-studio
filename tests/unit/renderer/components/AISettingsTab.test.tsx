import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { AISettingsTab } from '../../../../src/renderer/components/settings/AISettingsTab';

const mockSave = jest.fn();
let mockSettings: any;
let mockTools: any;

jest.mock('../../../../src/renderer/controllers/aiSettings.controller', () => ({
  useGetAISettings: () => ({ data: mockSettings, isLoading: false }),
  useSaveAISettings: () => ({ mutate: mockSave }),
  useGetAISettingsFilePath: () => ({ data: '/user/ai-settings.json' }),
}));
jest.mock('../../../../src/renderer/controllers/agent.controller', () => ({
  useListAgentTools: () => ({ data: mockTools }),
}));

const settings = (tools: Record<string, boolean>) => ({
  chat: {
    streamResponses: true,
    autoIncludeFileContext: true,
    showTokenCount: false,
    autoScrollToLatest: true,
  },
  tools,
  configuration: {
    allowAIInBackground: true,
    autoExecution: 'allowlist',
    autoContinue: true,
    autoGenerateMemories: true,
  },
  advanced: { maxWorkspaceFileCount: 5000 },
  secondBrain: {},
});

// The row of a tool: the nearest ancestor that also holds its switch.
const switchOf = (toolName: string): HTMLInputElement => {
  let row: HTMLElement | null = screen.getByText(toolName);
  while (row && !within(row).queryByRole('checkbox')) {
    row = row.parentElement;
  }
  return within(row as HTMLElement).getByRole('checkbox') as HTMLInputElement;
};

describe('the tool list of Settings > AI', () => {
  beforeEach(() => {
    mockSave.mockReset();
    mockTools = {
      success: true,
      tools: [
        {
          name: 'readFile',
          description: 'Read the contents of any text file within the project',
          category: 'files',
          readOnly: true,
        },
        {
          name: 'acme_write',
          description: 'Change a thing',
          category: 'acme.things',
          readOnly: false,
        },
      ],
    };
    mockSettings = settings({ acme_write: false });
  });

  it('lists what the main process says there is, on unless switched off', () => {
    render(<AISettingsTab />);

    expect(screen.getByText('Change a thing')).toBeTruthy();
    expect(switchOf('readFile').checked).toBe(true);
    expect(switchOf('acme_write').checked).toBe(false);
    // The tools of an extension that is off are not listed.
    expect(screen.queryByText('notebooks_cell_run')).toBeNull();
  });

  it('saves a tool that was on as off', () => {
    render(<AISettingsTab />);

    fireEvent.click(switchOf('readFile'));

    expect(mockSave).toHaveBeenCalledWith(
      expect.objectContaining({
        tools: { acme_write: false, readFile: false },
      }),
    );
  });

  it('saves a tool that was off as on', () => {
    render(<AISettingsTab />);

    fireEvent.click(switchOf('acme_write'));

    expect(mockSave).toHaveBeenCalledWith(
      expect.objectContaining({ tools: { acme_write: true } }),
    );
  });

  it('shows no tools before the list arrived, and keeps the planned ones apart', () => {
    mockTools = undefined;
    render(<AISettingsTab />);

    expect(screen.queryByText('readFile')).toBeNull();
    expect(switchOf('git_ops').disabled).toBe(true);
  });
});
