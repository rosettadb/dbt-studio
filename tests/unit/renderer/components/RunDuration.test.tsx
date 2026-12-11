import React from 'react';
import { act, render } from '@testing-library/react';
import {
  RunElapsed,
  formatRunDuration,
} from '../../../../src/renderer/components/chat/RunDuration';

describe('formatRunDuration', () => {
  it('counts whole seconds, then minutes, then hours', () => {
    expect(formatRunDuration(0)).toBe('0s');
    expect(formatRunDuration(999)).toBe('0s');
    expect(formatRunDuration(8_400)).toBe('8s');
    expect(formatRunDuration(59_999)).toBe('59s');
    expect(formatRunDuration(60_000)).toBe('1m 0s');
    expect(formatRunDuration(83_000)).toBe('1m 23s');
    expect(formatRunDuration(3_723_000)).toBe('1h 2m 3s');
  });

  it('reads 0s for a time that is not there yet', () => {
    expect(formatRunDuration(-500)).toBe('0s');
  });
});

describe('RunElapsed', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-01-01T00:00:10.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows the time since the message was sent and counts up', () => {
    const startedAt = Date.now() - 5_000;
    const { container } = render(<RunElapsed startedAt={startedAt} />);
    expect(container.textContent).toBe('5s');

    act(() => {
      jest.advanceTimersByTime(3_000);
    });
    expect(container.textContent).toBe('8s');

    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(container.textContent).toBe('1m 8s');
  });

  it('is right at once for a run that started while the chat was not shown', () => {
    // The chat is opened 2 minutes into the run.
    const { container } = render(
      <RunElapsed startedAt={Date.now() - 120_000} />,
    );
    expect(container.textContent).toBe('2m 0s');
  });

  it('starts over with a new run', () => {
    const { container, rerender } = render(
      <RunElapsed startedAt={Date.now() - 30_000} />,
    );
    expect(container.textContent).toBe('30s');

    rerender(<RunElapsed startedAt={Date.now()} />);
    expect(container.textContent).toBe('0s');
  });
});
