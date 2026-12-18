import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, setLogger } from 'react-query';
import { toast } from 'react-toastify';
import { ChatModePicker } from '../../../../src/renderer/components/chat/ChatModePicker';

// The mode of a chat: Ask (reads only), Code (changes, asks first) or
// Autopilot (changes, asks nothing). Autopilot is saved with the
// conversation by the main process.

jest.mock('react-toastify', () => ({
  toast: { info: jest.fn(), error: jest.fn(), success: jest.fn() },
}));

/** What the main process has saved, per conversation. */
let mockSaved: Record<number, boolean> = {};
let mockSaveError: Error | null = null;
const mockGetAutopilot = jest.fn(
  async (conversationId: number) => mockSaved[conversationId] === true,
);
const mockSetAutopilot = jest.fn(
  async (conversationId: number, enabled: boolean) => {
    if (mockSaveError) throw mockSaveError;
    mockSaved[conversationId] = enabled;
    return enabled;
  },
);
jest.mock('../../../../src/renderer/services/agent.service', () => ({
  getAutopilot: (conversationId: number) => mockGetAutopilot(conversationId),
  setAutopilot: (conversationId: number, enabled: boolean) =>
    mockSetAutopilot(conversationId, enabled),
}));

const mockClearAgentConfirms = jest.fn();
let mockRunningIds: number[] = [];
jest.mock('../../../../src/renderer/services/agentRuns.store', () => ({
  clearAgentConfirms: (conversationId: number) =>
    mockClearAgentConfirms(conversationId),
  getRunningConversationIds: () => mockRunningIds,
}));

setLogger({
  log: () => undefined,
  warn: () => undefined,
  error: () => undefined,
});

type Props = React.ComponentProps<typeof ChatModePicker>;

const renderPicker = (props: Partial<Props> = {}) => {
  const onToolModeChange = jest.fn();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <ChatModePicker
        conversationId={5}
        toolMode="agent"
        onToolModeChange={onToolModeChange}
        {...props}
      />
    </QueryClientProvider>,
  );
  return { ...view, onToolModeChange, queryClient };
};

const pickerButton = () => screen.getByRole('button', { name: /^Mode: / });

const openMenu = () => fireEvent.click(pickerButton());

beforeEach(() => {
  jest.clearAllMocks();
  mockSaved = {};
  mockSaveError = null;
  mockRunningIds = [];
});

describe('ChatModePicker', () => {
  it('shows Ask for a chat that only reads', () => {
    renderPicker({ toolMode: 'chat' });

    expect(pickerButton()).toHaveAccessibleName('Mode: Ask');
  });

  it('shows Code for a chat that changes things, with Autopilot off', async () => {
    renderPicker();

    await waitFor(() => expect(mockGetAutopilot).toHaveBeenCalledWith(5));
    expect(pickerButton()).toHaveAccessibleName('Mode: Code');
  });

  it('shows Autopilot when it was switched on for the conversation', async () => {
    mockSaved = { 5: true };
    renderPicker();

    await waitFor(() =>
      expect(pickerButton()).toHaveAccessibleName('Mode: Autopilot'),
    );
  });

  it('switches from Ask to Code: all the tools, still asking first', async () => {
    const { onToolModeChange } = renderPicker({ toolMode: 'chat' });

    openMenu();
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Code/ }));

    expect(onToolModeChange).toHaveBeenCalledWith('agent');
    await waitFor(() =>
      expect(mockSetAutopilot).toHaveBeenCalledWith(5, false),
    );
  });

  it('switches to Autopilot and lets through what waits for an answer', async () => {
    const { onToolModeChange } = renderPicker();
    await waitFor(() => expect(mockGetAutopilot).toHaveBeenCalled());

    openMenu();
    fireEvent.click(
      await screen.findByRole('menuitem', { name: /^Autopilot/ }),
    );

    expect(onToolModeChange).toHaveBeenCalledWith('agent');
    await waitFor(() => expect(mockSetAutopilot).toHaveBeenCalledWith(5, true));
    await waitFor(() => expect(mockClearAgentConfirms).toHaveBeenCalledWith(5));
    await waitFor(() =>
      expect(pickerButton()).toHaveAccessibleName('Mode: Autopilot'),
    );
  });

  it('switches back to Ask: only the tools that read', async () => {
    mockSaved = { 5: true };
    const { onToolModeChange } = renderPicker();
    await waitFor(() =>
      expect(pickerButton()).toHaveAccessibleName('Mode: Autopilot'),
    );

    openMenu();
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Ask/ }));

    expect(onToolModeChange).toHaveBeenCalledWith('chat');
    await waitFor(() =>
      expect(mockSetAutopilot).toHaveBeenCalledWith(5, false),
    );
  });

  it('does nothing when the mode that is on is picked again', async () => {
    const { onToolModeChange } = renderPicker();
    await waitFor(() => expect(mockGetAutopilot).toHaveBeenCalled());

    openMenu();
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Code/ }));

    expect(onToolModeChange).not.toHaveBeenCalled();
    expect(mockSetAutopilot).not.toHaveBeenCalled();
  });

  it('keeps Ask out of reach while the assistant works', async () => {
    renderPicker({ isRunning: true });
    await waitFor(() => expect(mockGetAutopilot).toHaveBeenCalled());

    openMenu();

    expect(
      await screen.findByRole('menuitem', { name: /^Ask/ }),
    ).toHaveAttribute('aria-disabled', 'true');
    expect(
      screen.getByRole('menuitem', { name: /^Autopilot/ }),
    ).not.toHaveAttribute('aria-disabled');
  });

  it('cannot be switched at all from Ask while the assistant works', () => {
    renderPicker({ toolMode: 'chat', isRunning: true });

    expect(pickerButton()).toBeDisabled();
  });

  it('offers no Autopilot before there is a conversation to save it with', async () => {
    renderPicker({ conversationId: undefined });

    openMenu();

    expect(
      await screen.findByRole('menuitem', { name: /^Autopilot/ }),
    ).toHaveAttribute('aria-disabled', 'true');
    expect(mockGetAutopilot).not.toHaveBeenCalled();
  });

  it('is locked when the chat cannot be used', () => {
    renderPicker({ disabled: true });

    expect(pickerButton()).toBeDisabled();
  });

  it('says so when Autopilot could not be saved', async () => {
    mockSaveError = new Error('disk full');
    renderPicker();
    await waitFor(() => expect(mockGetAutopilot).toHaveBeenCalled());

    openMenu();
    fireEvent.click(
      await screen.findByRole('menuitem', { name: /^Autopilot/ }),
    );

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Autopilot could not be switched: disk full',
      ),
    );
  });

  /**
   * Picks Autopilot from Ask in conversation 5, then shows the picker for
   * `shownId` (running) before the save fails.
   */
  const failAutopilotWhileRunning = async (shownId: number) => {
    let failSave: (error: Error) => void = () => undefined;
    mockSetAutopilot.mockImplementationOnce(
      () =>
        new Promise<boolean>((_resolve, reject) => {
          failSave = reject;
        }),
    );
    const { onToolModeChange, rerender, queryClient } = renderPicker({
      toolMode: 'chat',
    });
    await waitFor(() => expect(mockGetAutopilot).toHaveBeenCalled());
    openMenu();
    fireEvent.click(
      await screen.findByRole('menuitem', { name: /^Autopilot/ }),
    );
    await waitFor(() => expect(mockSetAutopilot).toHaveBeenCalledWith(5, true));

    rerender(
      <QueryClientProvider client={queryClient}>
        <ChatModePicker
          conversationId={shownId}
          toolMode="agent"
          onToolModeChange={onToolModeChange}
          isRunning
        />
      </QueryClientProvider>,
    );
    failSave(new Error('disk full'));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Autopilot could not be switched: disk full',
      ),
    );
    return onToolModeChange;
  };

  it('stays in Code when the save fails after a run was started in Autopilot', async () => {
    // Sent before the save settled: the run has all the tools
    mockRunningIds = [5];

    const onToolModeChange = await failAutopilotWhileRunning(5);

    expect(onToolModeChange).not.toHaveBeenCalledWith('chat');
  });

  it('goes back to Ask when the conversation running is another one than the save was for', async () => {
    mockRunningIds = [9];

    const onToolModeChange = await failAutopilotWhileRunning(9);

    expect(onToolModeChange).toHaveBeenLastCalledWith('chat');
  });

  it('stays in Ask when Autopilot could not be saved', async () => {
    mockSaveError = new Error('disk full');
    const { onToolModeChange } = renderPicker({ toolMode: 'chat' });
    await waitFor(() => expect(mockGetAutopilot).toHaveBeenCalled());

    openMenu();
    fireEvent.click(
      await screen.findByRole('menuitem', { name: /^Autopilot/ }),
    );

    expect(onToolModeChange).toHaveBeenNthCalledWith(1, 'agent');
    await waitFor(() =>
      expect(onToolModeChange).toHaveBeenLastCalledWith('chat'),
    );
  });
});
