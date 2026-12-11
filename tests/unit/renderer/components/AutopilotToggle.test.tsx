import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, setLogger } from 'react-query';
import { toast } from 'react-toastify';
import { AutopilotToggle } from '../../../../src/renderer/components/chat/AutopilotToggle';
import { ChatLookProvider } from '../../../../src/renderer/components/chat/chatLook';

// Autopilot of a conversation: on, the assistant runs what it would
// otherwise ask about. Saved with the conversation by the main process.

jest.mock('react-toastify', () => ({
  toast: { info: jest.fn(), error: jest.fn(), success: jest.fn() },
}));

/** What the main process has saved, per conversation. */
let mockSaved: Record<number, boolean> = {};
const mockGetAutopilot = jest.fn(
  async (conversationId: number) => mockSaved[conversationId] === true,
);
const mockSetAutopilot = jest.fn(
  async (conversationId: number, enabled: boolean) => {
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
jest.mock('../../../../src/renderer/services/agentRuns.store', () => ({
  clearAgentConfirms: (conversationId: number) =>
    mockClearAgentConfirms(conversationId),
}));

setLogger({
  log: () => undefined,
  warn: () => undefined,
  error: () => undefined,
});

const renderToggle = (
  props: React.ComponentProps<typeof AutopilotToggle>,
  look: 'panel' | 'workspace' = 'panel',
) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const tree = (next: React.ComponentProps<typeof AutopilotToggle>) => (
    <QueryClientProvider client={queryClient}>
      <ChatLookProvider value={look}>
        <AutopilotToggle {...next} />
      </ChatLookProvider>
    </QueryClientProvider>
  );
  const view = render(tree(props));
  return {
    ...view,
    show: (next: React.ComponentProps<typeof AutopilotToggle>) =>
      view.rerender(tree(next)),
  };
};

const toggle = () => screen.getByRole('switch', { name: 'Autopilot' });

beforeEach(() => {
  jest.clearAllMocks();
  mockSaved = {};
});

describe('AutopilotToggle', () => {
  it('is off for a conversation it was never switched on for', async () => {
    renderToggle({ conversationId: 5 });

    await waitFor(() => expect(mockGetAutopilot).toHaveBeenCalledWith(5));
    expect(toggle()).toHaveAttribute('aria-checked', 'false');
    expect(toggle()).toHaveTextContent(/^Autopilot\s*off$/u);
    expect(toggle()).toHaveAttribute('aria-disabled', 'false');
  });

  it('is on for a conversation it was saved on for', async () => {
    mockSaved[5] = true;
    renderToggle({ conversationId: 5 });

    await waitFor(() =>
      expect(toggle()).toHaveAttribute('aria-checked', 'true'),
    );
    expect(toggle()).toHaveTextContent(/^Autopilot\s*on$/u);
  });

  it('switches on with a click, and takes the prompts that are waiting off the screen', async () => {
    renderToggle({ conversationId: 5 });
    await waitFor(() => expect(mockGetAutopilot).toHaveBeenCalled());

    fireEvent.click(toggle());

    await waitFor(() =>
      expect(toggle()).toHaveAttribute('aria-checked', 'true'),
    );
    expect(mockSetAutopilot).toHaveBeenCalledWith(5, true);
    // The main process allows what was waiting; the prompts go with that
    expect(mockClearAgentConfirms).toHaveBeenCalledWith(5);
  });

  it('switches off again, and leaves the prompts alone', async () => {
    mockSaved[5] = true;
    renderToggle({ conversationId: 5 });
    await waitFor(() =>
      expect(toggle()).toHaveAttribute('aria-checked', 'true'),
    );

    fireEvent.click(toggle());

    await waitFor(() =>
      expect(toggle()).toHaveAttribute('aria-checked', 'false'),
    );
    expect(mockSetAutopilot).toHaveBeenCalledWith(5, false);
    expect(mockClearAgentConfirms).not.toHaveBeenCalled();
  });

  it('is switched with the keyboard', async () => {
    renderToggle({ conversationId: 5 });
    await waitFor(() => expect(mockGetAutopilot).toHaveBeenCalled());
    expect(toggle()).toHaveAttribute('tabindex', '0');

    fireEvent.keyDown(toggle(), { key: ' ' });
    await waitFor(() =>
      expect(toggle()).toHaveAttribute('aria-checked', 'true'),
    );

    fireEvent.keyDown(toggle(), { key: 'Enter' });
    await waitFor(() =>
      expect(toggle()).toHaveAttribute('aria-checked', 'false'),
    );

    // Any other key is not for it
    fireEvent.keyDown(toggle(), { key: 'a' });
    expect(mockSetAutopilot).toHaveBeenCalledTimes(2);
  });

  it('is kept per conversation', async () => {
    mockSaved[5] = true;
    const { show } = renderToggle({ conversationId: 5 });
    await waitFor(() =>
      expect(toggle()).toHaveAttribute('aria-checked', 'true'),
    );

    show({ conversationId: 6 });

    await waitFor(() => expect(mockGetAutopilot).toHaveBeenCalledWith(6));
    expect(toggle()).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(toggle());
    await waitFor(() => expect(mockSetAutopilot).toHaveBeenCalledWith(6, true));
    expect(mockSaved).toEqual({ 5: true, 6: true });
  });

  it('cannot be switched for a chat without a conversation', () => {
    renderToggle({});

    expect(toggle()).toHaveAttribute('aria-disabled', 'true');
    expect(toggle()).toHaveAttribute('aria-checked', 'false');
    expect(toggle()).toHaveAttribute('tabindex', '-1');

    fireEvent.click(toggle());
    fireEvent.keyDown(toggle(), { key: 'Enter' });

    expect(mockGetAutopilot).not.toHaveBeenCalled();
    expect(mockSetAutopilot).not.toHaveBeenCalled();
  });

  it('cannot be switched in a chat that cannot be used', async () => {
    renderToggle({ conversationId: 5, disabled: true });
    await waitFor(() => expect(mockGetAutopilot).toHaveBeenCalled());

    fireEvent.click(toggle());

    expect(toggle()).toHaveAttribute('aria-disabled', 'true');
    expect(mockSetAutopilot).not.toHaveBeenCalled();
  });

  it('says so when it could not be switched, and stays as it was', async () => {
    mockSetAutopilot.mockRejectedValueOnce(new Error('database is locked'));
    renderToggle({ conversationId: 5 });
    await waitFor(() => expect(mockGetAutopilot).toHaveBeenCalled());

    fireEvent.click(toggle());

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Autopilot could not be switched: database is locked',
      ),
    );
    expect(toggle()).toHaveAttribute('aria-checked', 'false');
    expect(mockClearAgentConfirms).not.toHaveBeenCalled();
    // And can be tried again
    await waitFor(() =>
      expect(toggle()).toHaveAttribute('aria-disabled', 'false'),
    );
  });

  it('works the same in the look of the AI workspace', async () => {
    renderToggle({ conversationId: 5 }, 'workspace');
    await waitFor(() => expect(mockGetAutopilot).toHaveBeenCalled());

    fireEvent.click(toggle());

    await waitFor(() =>
      expect(toggle()).toHaveAttribute('aria-checked', 'true'),
    );
    expect(mockSetAutopilot).toHaveBeenCalledWith(5, true);
  });
});
